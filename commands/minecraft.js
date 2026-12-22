const http = require('http');
const https = require('https');
const { EmbedBuilder } = require('discord.js');

const REQUEST_TIMEOUT_MS = 10_000;

function shouldAllowInsecureTls(urlObj) {
  const flag = (process.env.CRAFTY_INSECURE_TLS || '').trim().toLowerCase();
  if (flag === 'true' || flag === '1' || flag === 'yes') return true;
  if (flag === 'false' || flag === '0' || flag === 'no') return false;

  // Crafty Controller defaults to a self-signed certificate on local/LAN addresses.
  const host = urlObj.hostname;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'host.docker.internal' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  );
}

function craftyRequest(baseUrl, endpointPath, token) {
  return new Promise((resolve, reject) => {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const urlObj = new URL(`${cleanBase}${endpointPath}`);
    const isHttps = urlObj.protocol === 'https:';
    const transport = isHttps ? https : http;

    const options = {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },
      timeout: REQUEST_TIMEOUT_MS,
      ...(isHttps ? { rejectUnauthorized: !shouldAllowInsecureTls(urlObj) } : {}),
    };

    const req = transport.request(urlObj, options, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = body ? JSON.parse(body) : null;
        } catch {
          parsed = null;
        }

        if (res.statusCode < 200 || res.statusCode >= 300) {
          const detail =
            parsed?.error_data || parsed?.error || parsed?.message || body.slice(0, 200);
          return reject(new Error(`HTTP ${res.statusCode}${detail ? `: ${detail}` : ''}`));
        }

        if (!parsed || typeof parsed !== 'object') {
          return reject(new Error('Invalid JSON response from Crafty Controller'));
        }

        resolve(parsed);
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error('Request to Crafty Controller timed out'));
    });
    req.on('error', reject);
    req.end();
  });
}

function formatPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 'N/A';
  return `${num.toFixed(1)}%`;
}

function formatMemoryValue(mem) {
  if (mem === undefined || mem === null || mem === '') return null;
  if (typeof mem === 'string') {
    const trimmed = mem.trim();
    if (!trimmed || trimmed === '0' || trimmed === '0B') return null;
    return trimmed;
  }
  const bytes = Number(mem);
  if (!Number.isFinite(bytes) || bytes <= 0) return null;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  return `${bytes} B`;
}

function resolveStatus(stats) {
  if (!stats) return { emoji: '⚪', label: 'Desconocido', online: false };
  if (stats.crashed) return { emoji: '💥', label: 'Caído', online: false };
  if (stats.updating) return { emoji: '🔄', label: 'Actualizando', online: false };
  if (stats.waiting_start) return { emoji: '🟡', label: 'Iniciando', online: false };
  if (stats.running === true || stats.running === 'True') {
    return { emoji: '🟢', label: 'En línea', online: true };
  }
  return { emoji: '🔴', label: 'Apagado', online: false };
}

const DEFAULT_CRAFTY_URL = 'https://minecraft.dfsys.cl';

module.exports = {
  name: 'minecraft',
  aliases: ['mc', 'crafty'],
  description: 'List Crafty Controller Minecraft servers with status, CPU and RAM usage',
  async execute(message) {
    const craftyUrl = (process.env.CRAFTY_URL || DEFAULT_CRAFTY_URL).trim();
    const craftyToken = (process.env.CRAFTY_TOKEN || '').trim();

    if (!craftyToken) {
      return message.reply(
        '❌ Crafty Controller no está configurado. Define `CRAFTY_TOKEN` en el `.env` de `misc-discord`.'
      );
    }

    try {
      const serversPayload = await craftyRequest(craftyUrl, '/api/v2/servers', craftyToken);
      const servers = Array.isArray(serversPayload.data) ? serversPayload.data : [];

      if (servers.length === 0) {
        return message.reply('ℹ️ No se encontraron servidores en Crafty Controller.');
      }

      const entries = await Promise.all(
        servers.map(async (server) => {
          const serverId = server.server_id || server.id;
          const fallbackName = server.server_name || server.name || String(serverId);
          try {
            const statsPayload = await craftyRequest(
              craftyUrl,
              `/api/v2/servers/${encodeURIComponent(serverId)}/stats`,
              craftyToken
            );
            return {
              server,
              name:
                statsPayload?.data?.server_id?.server_name ||
                statsPayload?.data?.server_name ||
                fallbackName,
              stats: statsPayload?.data || null,
              error: null,
            };
          } catch (err) {
            return {
              server,
              name: fallbackName,
              stats: null,
              error: err.message || 'Error al obtener stats',
            };
          }
        })
      );

      let onlineCount = 0;
      const embed = new EmbedBuilder()
        .setTitle('⛏️ Servidores de Minecraft (Crafty)')
        .setTimestamp();

      for (const entry of entries.slice(0, 25)) {
        const status = resolveStatus(entry.stats);
        if (status.online) onlineCount += 1;

        if (entry.error) {
          embed.addFields({
            name: `⚠️ ${entry.name}`,
            value: `No se pudieron leer las estadísticas (${entry.error})`,
            inline: false,
          });
          continue;
        }

        const stats = entry.stats || {};
        const cpuText = formatPercent(stats.cpu);
        const memPctText = formatPercent(stats.mem_percent);
        const memAbs = formatMemoryValue(stats.mem ?? stats.memory_usage);
        const ramText = memAbs ? `${memPctText} (${memAbs})` : memPctText;

        const details = [
          `**Estado:** ${status.emoji} ${status.label}`,
          `**CPU:** ${cpuText} · **RAM:** ${ramText}`,
        ];

        const onlinePlayers = stats.online;
        const maxPlayers = stats.max ?? stats.max_players;
        if (status.online && onlinePlayers !== undefined && maxPlayers !== undefined) {
          details.push(`**Jugadores:** ${onlinePlayers}/${maxPlayers}`);
        }

        const version = stats.version && stats.version !== 'False' ? stats.version : null;
        const port = entry.server.server_port || stats.server_port;
        const metaParts = [];
        if (version) metaParts.push(`v${version}`);
        if (port) metaParts.push(`Puerto ${port}`);
        if (metaParts.length > 0) {
          details.push(`*${metaParts.join(' · ')}*`);
        }

        embed.addFields({
          name: `${status.emoji} ${entry.name}`,
          value: details.join('\n'),
          inline: false,
        });
      }

      embed
        .setColor(onlineCount > 0 ? 0x2ecc71 : 0xe74c3c)
        .setFooter({ text: `${onlineCount}/${entries.length} servidores en línea` });

      await message.channel.send({ embeds: [embed] });
    } catch (error) {
      console.error('[minecraft] Crafty API error:', error);
      await message.reply(
        `❌ No se pudo consultar Crafty Controller: ${error.message || error}`
      );
    }
  },
};

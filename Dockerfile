FROM node:20-bookworm-slim

RUN apt-get update && \
    apt-get upgrade -y --no-install-recommends && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Create a non-root user to run the bot.
RUN groupadd -r misc && useradd -r -g misc misc

# Copy dependency manifests first for better layer caching.
COPY package*.json ./

# Install production dependencies.
# Use npm install instead of npm ci because lockfile native platform packages
# may not match the container's architecture.
RUN npm install --legacy-peer-deps --omit=dev && \
    rm -rf /root/.npm /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /opt/yarn* \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Copy application code.
COPY . .

# Remove package-lock.json if it was copied, since npm install regenerated it
# and we don't want platform-specific lockfiles to confuse future builds.
RUN rm -f package-lock.json

# Run as the non-root user.
USER misc

CMD ["node", "index.js"]

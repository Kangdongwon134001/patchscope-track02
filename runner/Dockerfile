FROM node:24-bookworm
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/patchscope-browsers
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts && ./node_modules/.bin/playwright install --with-deps chromium \
    && chmod -R a+rX /opt/patchscope-browsers
COPY src/core/contracts.ts ./src/core/contracts.ts
COPY runner/cli.mjs ./runner/cli.mjs
USER node
ENTRYPOINT ["node","--experimental-strip-types","runner/cli.mjs"]

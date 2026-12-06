FROM node:22-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb

ENV NODE_ENV=production
WORKDIR /srv

COPY cloud/package.json cloud/package-lock.json cloud/
RUN cd cloud && npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY platform/package.json platform/
COPY platform/src platform/src
COPY sprints sprints
COPY cloud/src cloud/src
COPY cloud/migrations cloud/migrations

USER node
WORKDIR /srv/cloud
EXPOSE 8080
CMD ["node", "src/server.mjs"]

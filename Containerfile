# Two stages: npm builds the client and installs production packages, then a
# runtime image with plain node, git and ssh (for the misc_claude notes repo).
FROM docker.io/library/node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY vite.config.js ./
COPY client ./client
COPY plugins ./plugins
RUN npm run build \
 && ! grep -rlE "https?://(unpkg\.com|cdn\.jsdelivr\.net|esm\.sh|fonts\.googleapis\.com|fonts\.gstatic\.com)" dist --include=*.html --include=*.css --include=*.js
RUN npm prune --omit=dev

FROM docker.io/library/node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33
# git and ssh for the notes repo (over ssh.github.com:443; port 22 is blocked).
# ImageMagick for edit_image: PNG and GIF are built in, plus JPEG and WebP; nothing else.
RUN apk add --no-cache git openssh-client imagemagick imagemagick-jpeg imagemagick-webp \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY --from=build /src/node_modules ./node_modules
COPY --from=build /src/dist ./dist
COPY package.json ./
COPY server ./server
# Our deny-by-default ImageMagick policy; the build fails if magick doesn't load it.
RUN cp server/claude/imagemagick/policy.xml /etc/ImageMagick-7/policy.xml \
 && magick -list policy | grep -q 'pattern: {PNG,JPEG,GIF,WEBP,INFO,XC}' \
 && ! magick txt:/etc/hostname info: >/dev/null 2>&1
COPY prompts ./prompts
COPY plugins ./plugins
ARG VERSION=dev
ENV VERSION=$VERSION NODE_ENV=production DATA_DIR=/data
# Owned by the app user, so a fresh volume on /data (CI's anonymous one) is writable.
RUN mkdir -p /data/canvases /data/files /data/history /data/library && chown -R 10001:10001 /data
VOLUME /data
# A numeric UID above 0: a name can map to root.
USER 10001:10001
EXPOSE 3000
CMD ["node", "server/main.js"]

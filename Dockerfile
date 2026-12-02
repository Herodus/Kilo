FROM node:22-slim

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY database ./database
COPY public ./public
COPY views ./views
COPY index.js movie-download.js storage.js video-links.js ./

EXPOSE 10000

CMD ["npm", "start"]
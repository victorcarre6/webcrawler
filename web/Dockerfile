# syntax=docker/dockerfile:1
FROM node:22-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html postcss.config.js tailwind.config.ts tsconfig*.json vite.config.ts ./
COPY public ./public
COPY src ./src
# lien d'accueil facultatif de l'en-tête, lu par Vite au build
ARG VITE_HOME_URL=
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY server ./server
COPY --from=frontend /app/dist ./dist
EXPOSE 8080
USER node
CMD ["node", "server/server.js"]

# Production Dockerfile for Unbrekt Frontend (Vite + Nginx)
FROM node:20-alpine AS builder

WORKDIR /app

ARG VITE_API_URL=https://api.unbrekt.com
ARG VITE_APP_URL=https://unbrekt.com
ARG VITE_GOOGLE_CLIENT_ID
ARG VITE_GITHUB_CLIENT_ID

ENV VITE_API_URL=$VITE_API_URL
ENV VITE_APP_URL=$VITE_APP_URL
ENV VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID
ENV VITE_GITHUB_CLIENT_ID=$VITE_GITHUB_CLIENT_ID

COPY package*.json ./
RUN npm install

COPY . ./
RUN npm run build

# Nginx Alpine runtime
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 7509

CMD ["nginx", "-g", "daemon off;"]

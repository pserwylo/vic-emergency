FROM node
WORKDIR /app
COPY package.json /app
RUN npm install
COPY . /app
RUN npm run client:build
CMD ["npm","run", "server:start"]

module.exports = {
  apps: [
    {
      name: "sso",
      script: "server.js",
      // interpreter: "/home/monita/.nvm/versions/node/v24.22.3/bin/node",
      node_args: "--env-file=.env",
      env: {
        NODE_ENV: "production",
        HOST: "0.0.0.0",
        PORT: 5500,
      },
    },
  ],
};

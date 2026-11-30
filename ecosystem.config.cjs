module.exports = {
  apps: [
    {
      name: "sso",
      script: "server.js",
      node_args: "--env-file=.env",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};

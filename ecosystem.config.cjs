module.exports = {
  apps: [
    {
      name: 'robodash-dashboard',
      script: 'server.js',
      env: {
        NODE_ENV: 'production',
        PORT: 3002,
      },
    },
  ],
};

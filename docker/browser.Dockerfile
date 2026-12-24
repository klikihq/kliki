# syntax=docker/dockerfile:1
# The browser for "Record with AI". The version must match playwright-core in
# packages/autopilot; a test checks that.
FROM mcr.microsoft.com/playwright:v1.66.1-noble@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199
RUN npm install --global playwright@1.66.1 && npm cache clean --force
USER pwuser
ENV HOME=/home/pwuser
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/').then(()=>process.exit(0),()=>process.exit(1))"]
CMD ["playwright", "run-server", "--host", "0.0.0.0", "--port", "3000"]

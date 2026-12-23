// Waits until an address answers, for up to two minutes.
// Usage: node scripts/wait-for.mjs http://127.0.0.1:3100/api/health
const [url] = process.argv.slice(2);
for (let i = 0; i < 240; i++) {
  const ok = await fetch(url).then(
    (r) => r.ok,
    () => false,
  );
  if (ok) process.exit(0);
  await new Promise((resolve) => setTimeout(resolve, 500));
}
console.error(`${url} did not answer.`);
process.exit(1);

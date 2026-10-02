import fetch from 'node-fetch';
async function run() {
  const res = await fetch('http://localhost:3001/api/customers');
  console.log(res.status);
}
run();

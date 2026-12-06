import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const workspace = fileURLToPath(new URL('../../', import.meta.url));
if (process.env.AUDIT_INTEGRATION !== '1') throw new Error('Run only with AUDIT_INTEGRATION=1; creates and removes its own audit_ database.');
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { writeFile, rm } from 'node:fs/promises';
const require = createRequire(new URL('../package.json', import.meta.url));
const postgres = require('postgres');
const dotenv = require('dotenv');
dotenv.config({path:new URL('../.env', import.meta.url), quiet:true});
const source = process.env.DATABASE_URL;
const databaseName = `audit_browser_${Date.now()}`;
const admin = postgres(source,{max:1,onnotice:()=>{}});
await admin.unsafe(`CREATE DATABASE ${databaseName}`);
const dbUrl = new URL(source); dbUrl.pathname = `/${databaseName}`;
process.env.DATABASE_URL = dbUrl.toString();
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = randomUUID();
process.env.COOKIE_SECRET = randomUUID();
process.env.COOKIE_DOMAIN = '';
process.env.AUDIT_INTEGRATION = '1';
process.env.CORS_ORIGIN = 'http://localhost:3010,http://127.0.0.1:3010';
let app, vite, closeDatabase, tempAttachmentsDir;
const credentialPath = process.env.AUDIT_BROWSER_CREDENTIALS;
if (credentialPath && !/^\/tmp\/rc1015-browser-[a-z0-9-]+\.json$/.test(credentialPath)) throw new Error('Fixture credentials require a private task-specific /tmp path.');
async function cleanup() {
 await vite?.close(); await app?.close(); await closeDatabase?.();
 await admin.unsafe(`DROP DATABASE ${databaseName} WITH (FORCE)`); await admin.end();
 if(credentialPath)await rm(credentialPath,{force:true});
 if(tempAttachmentsDir)await rm(tempAttachmentsDir,{recursive:true,force:true});
}
try {
 const backend = await import(workspace+'/server/src/index.ts');
 ({closeDatabase} = await import(workspace+'/server/src/db/index.ts'));
 app = await backend.buildApp(); await app.ready();
 const {fixtureSession} = await import(workspace+'/server/tests/authFixture.ts');
 const token = await fixtureSession(app);
 if (process.env.AUDIT_ACCESS_ROLES === '1') {
   const {db} = await import(workspace+'/server/src/db/index.ts');
   const {users} = await import(workspace+'/server/src/db/schema.ts');
   const {hash} = await import('@node-rs/argon2');
   await db.insert(users).values({email:'legacy-cashier@example.invalid',fullName:'Historický pokladník',
     role:'cashier',passwordHash:await hash('Synthetic-roles-test-phrase-91')});
 }

 if(credentialPath){
   const {db}=await import(workspace+'/server/src/db/index.ts');
   const {users}=await import(workspace+'/server/src/db/schema.ts');
   const {eq}=await import('drizzle-orm');
   const {hash}=await import('@node-rs/argon2');
   const password=randomUUID()+randomUUID(),email='browser-reauth@audit.invalid';
   await db.update(users).set({email,passwordHash:await hash(password)}).where(eq(users.id,app.jwt.verify(token).userId));
   await writeFile(credentialPath,JSON.stringify({email,password}),{mode:0o600,flag:'wx'});
 }
 const call = async (method,url,payload) => {
  const result = await app.inject({method,url,payload,cookies:{sessionId:token},headers:{'idempotency-key':randomUUID()}});
  if (result.statusCode >= 400) throw new Error(`${method} ${url}: ${result.statusCode} ${result.body}`);
  return result.json().data;
 };
 const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 await call('PUT','/api/settings',{companyName:'ZZ-AUDIT-IZO Pronájmy',ico:'00000001',address:'Testovací 1',overdueGraceDays:0});
 const cust = await call('POST','/api/customers',{name:'ZZ-AUDIT-IZO Nájem',variableSymbol:'9876501'});
 const archived = await call('POST','/api/customers',{name:'ZZ-AUDIT-IZO Archiv',variableSymbol:'9876502'});
 await call('PATCH',`/api/customers/${archived.id}/archive`,{});
 const equipment = await call('POST','/api/equipment',{name:'ZZ-AUDIT-IZO Zařízení',type:'QA',monthlyPrice:'1001'});
 const rental = await call('POST','/api/rentals',{customerId:cust.id,equipmentId:equipment.id,startDate:today.slice(0,7)+'-01',monthlyPrice:'1001',variableSymbol:'9876501'});
 await call('POST','/api/finance/cash-payments',{customerId:cust.id,items:[{scheduleId:rental.schedules[0].id,amount:'107'}],paymentDate:today,receiptNumber:'AUDIT-IZO-107'});
 await call('PUT','/api/settings',{companyName:'ZZ-AUDIT-IZO Pronájmy',ico:'00000001',address:'Testovací 1',overdueGraceDays:0});
 if (process.env.AUDIT_PREPARE_BACKUP === '1') {
   if (!process.env.BACKUP_DIR?.startsWith('/tmp/')) throw new Error('Use a disposable backup directory.');
   if (!process.env.ATTACHMENTS_DIR) {
     tempAttachmentsDir = `/tmp/audit-attachments-${databaseName}`;
     process.env.ATTACHMENTS_DIR = tempAttachmentsDir;
   }
   await call('POST','/api/documents',{ customerId:cust.id, fileName:'fixture.png', mimeType:'image/png', fileUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=' });
   const result = spawnSync(process.execPath, ['ops/backup-loop.mjs', '--once'], {
     cwd: workspace + '/server', env: { ...process.env, PG_CLIENT_CONTAINER: process.env.PG_CLIENT_CONTAINER || 'rental_postgres', BACKUP_KEY: Buffer.from(randomUUID().slice(0, 32)).toString('base64') }, stdio: 'inherit',
   });
   if (result.status !== 0) throw new Error('Synthetic backup verification failed.');
 }
 await app.listen({port:3011,host:'127.0.0.1'});
 const viteModule = await import(workspace+'/node_modules/vite/dist/node/index.js');
 vite = await viteModule.createServer({root:workspace,cacheDir:'/tmp/rental-browser-vite-'+databaseName,configFile:workspace+'/vite.config.ts',server:{watch:{ignored:['**/audit/**','**/docs/**']},host:'127.0.0.1',port:3010,strictPort:true,proxy:{'/api':{target:'http://127.0.0.1:3011',changeOrigin:true}}},plugins:[{name:'audit-synthetic-login',configureServer(server){server.middlewares.use('/audit-harness',(req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({isolated:true,protocol:'release-audit-v1'}));});server.middlewares.use('/audit-mobile',(req,res)=>{res.setHeader('Content-Type','text/html');res.end('<html lang="cs"><title>Izolované ověření 390 px</title><body style="margin:0;background:#ddd"><iframe title="Aplikace 390 px" src="/dashboard" style="width:390px;height:844px;border:0"></iframe></body></html>');});server.middlewares.use('/audit-login',(req,res)=>{res.setHeader('Set-Cookie',`sessionId=${token}; Path=/; HttpOnly; SameSite=Lax`);res.writeHead(302,{Location:'/dashboard'});res.end();});}}]});
 await vite.listen();
 console.log('AUDIT_BROWSER_READY port=3010 (isolated synthetic database)');
 process.once('SIGINT',()=>{cleanup().then(()=>process.exit(0));});
 process.once('SIGTERM',()=>{cleanup().then(()=>process.exit(0));});
} catch (error) {
 console.error(error.message); await cleanup(); process.exit(1);
}

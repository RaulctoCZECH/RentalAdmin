/** Complete domestic identity: prefix, account AND bank must match. */
export function canonicalBankAccount(value?: string | null): string | null {
  const match = /^(?:(\d{1,6})-)?(\d{1,16})\/(\d{4})$/.exec((value || '').replace(/\s/g,''));
  if (!match || match[3] === '0000') return null;
  let prefix=match[1] || '', account=match[2];
  if (!prefix && account.length>10) { const padded=account.padStart(16,'0');prefix=padded.slice(0,6);account=padded.slice(6); }
  if(account.length>10)return null;
  prefix=prefix.replace(/^0+/,'');account=account.replace(/^0+/,'');
  return account ? `${prefix ? prefix+'-' : ''}${account}/${match[3]}` : null;
}

export function aboCounterAccount(number: string, constantSymbol: string): string {
  // GPC 075: account 20-35; bank in the padded BBBBKSYM field 72-81.
  // Fio official specification: https://www.fio.sk/docs/cz/API_Bankovnictvi.pdf (GPC).
  const bank=constantSymbol.trim().padStart(10,'0').slice(2,6);
  return canonicalBankAccount(`${number.trim()}/${bank}`) ?? number.trim();
}

export function resolveBankMatch(
  payment:{vs:string;counterAccount:string},
  symbols:Array<{customerId:string;vs:string|null}>,
  accounts:Array<{customerId:string;account:string|null}>,
): {customerId:string|null;warning:string|null} {
  const vs=payment.vs.replace(/^0+/,'');
  const vsOwners=new Set(vs ? symbols.filter(row=>(row.vs||'').replace(/^0+/,'')===vs).map(row=>row.customerId) : []);
  const account=canonicalBankAccount(payment.counterAccount);
  const accountOwners=new Set(account ? accounts.filter(row=>canonicalBankAccount(row.account)===account).map(row=>row.customerId) : []);
  if(vsOwners.size>1)return {customerId:null,warning:'VS patří více zákazníkům. Vyberte zákazníka ručně.'};
  if(accountOwners.size>1)return {customerId:null,warning:'Protiúčet je evidován u více zákazníků. Vyberte zákazníka ručně.'};
  const vsOwner=[...vsOwners][0],accountOwner=[...accountOwners][0];
  if(vsOwner&&accountOwner&&vsOwner!==accountOwner)return {customerId:null,warning:'VS a evidovaný protiúčet patří různým zákazníkům. Platba vyžaduje ruční kontrolu.'};
  return {customerId:vsOwner||accountOwner||null,warning:null};
}

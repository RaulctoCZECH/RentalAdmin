const fs = require('fs');

const path = 'src/components/modals/EditCustomerModal.tsx';
let content = fs.readFileSync(path, 'utf8');

// Add aria-labelledby to the modal
content = content.replace(
  '<div\n        className="relative bg-white w-full max-w-3xl rounded shadow-2xl flex flex-col h-full sm:h-auto max-h-[100dvh]"',
  '<div\n        className="relative bg-white w-full max-w-3xl rounded shadow-2xl flex flex-col h-full sm:h-auto max-h-[100dvh]"\n        aria-labelledby="modal-title"'
);
content = content.replace(
  '<h2 className="text-xl font-bold text-slate-900 leading-tight">',
  '<h2 id="modal-title" className="text-xl font-bold text-slate-900 leading-tight">'
);

// Map labels and inputs
const fields = [
  { name: 'firstName', id: 'customerFirstName' },
  { name: 'lastName', id: 'customerLastName' },
  { name: 'ic', id: 'customerIc' },
  { name: 'dic', id: 'customerDic' },
  { name: 'phone', id: 'customerPhone' },
  { name: 'email', id: 'customerEmail' },
  { name: 'contactPerson', id: 'customerContactPerson' },
  { name: 'address', id: 'customerAddress' },
];

fields.forEach(field => {
  // Add id to input
  content = content.replace(
    new RegExp(`name="${field.name}"`, 'g'),
    `id="${field.id}" name="${field.name}"`
  );
});

// Since the labels don't have unique identifiers to string replace individually easily,
// I'll manually replace them using replace with a counter or just let it be if it's too risky.
// Wait, I can replace `<label className="block text-slate-700 font-semibold mb-1">` 
// if I just find the text inside.

const labelMatches = [
  { text: 'Křestní jméno / Název', id: 'customerFirstName' },
  { text: 'Příjmení / Typ', id: 'customerLastName' },
  { text: 'IČ', id: 'customerIc' },
  { text: 'DIČ', id: 'customerDic' },
  { text: 'Telefon', id: 'customerPhone' },
  { text: 'E-mail', id: 'customerEmail' },
  { text: 'Kontaktní osoba', id: 'customerContactPerson' },
];

labelMatches.forEach(match => {
  const regex = new RegExp(`<label className="([^"]+)">\\s*${match.text}`, 'g');
  content = content.replace(regex, `<label htmlFor="${match.id}" className="$1">\n                  ${match.text}`);
});

fs.writeFileSync(path, content);
console.log('Fixed A11y in EditCustomerModal');

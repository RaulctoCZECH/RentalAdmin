export function readFileDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Soubor „${file.name}“ se nepodařilo přečíst.`));
    reader.onabort = reader.onerror;
    reader.readAsDataURL(file);
  });
}

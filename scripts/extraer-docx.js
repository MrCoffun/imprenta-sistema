const fs = require('fs');
const path = require('path');

const docxPath = process.argv[2];
const xmlPath = process.argv[3];
if (!docxPath || !xmlPath) {
    console.error('Uso: node extraer-docx.js <ruta.docx> <document.xml>');
    process.exit(1);
}

let xml = fs.readFileSync(xmlPath, 'utf8');
xml = xml.replace(/<w:tab[^/]*\/>/g, '\t');
xml = xml.replace(/<w:br[^/]*\/>/g, '\n');
xml = xml.replace(/<\/w:p>/g, '\n');
xml = xml.replace(/<[^>]+>/g, '');
xml = xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"');
const lines = xml.split(/\n/).map(l => l.trim()).filter(Boolean);
console.log('---', path.basename(docxPath), '---\n');
console.log(lines.join('\n'));
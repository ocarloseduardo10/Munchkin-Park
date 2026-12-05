// Helper para testes: executa uma operação crypto com a chave definida no env.
// Uso: node scripts/_crypto_op.mjs <op> <value>   (op: encrypt|decrypt|blind|blindPrev|needsRe|hasPrev)
import { encrypt, decrypt, blindIndex, blindIndexPrevious, needsReencryption, hasPreviousKey } from './crypto.mjs';
const [op, val] = process.argv.slice(2);
let r;
switch (op) {
  case 'encrypt': r = encrypt(val); break;
  case 'decrypt': r = decrypt(val); break;
  case 'blind': r = blindIndex(val); break;
  case 'blindPrev': r = blindIndexPrevious(val); break;
  case 'needsRe': r = needsReencryption(val); break;
  case 'hasPrev': r = hasPreviousKey(); break;
  default: r = null;
}
process.stdout.write(JSON.stringify(r));

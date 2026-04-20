import db from './src/database/connection';
const tabelas = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
console.log(tabelas);
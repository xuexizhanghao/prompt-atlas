// AI 整理过的模型说明。hash 与当前公开说明不一致时视为过期
export function createModelNotes(db){
 db.exec('CREATE TABLE IF NOT EXISTS model_notes(model_id INTEGER PRIMARY KEY,source_hash TEXT NOT NULL,note TEXT NOT NULL,updated_at TEXT NOT NULL)');
 return {
  get(id,hash){
   const row=db.prepare('SELECT source_hash,note FROM model_notes WHERE model_id=?').get(id);
   return row&&row.source_hash===hash?JSON.parse(row.note):null;
  },
  save(id,hash,note){
   db.prepare('INSERT INTO model_notes(model_id,source_hash,note,updated_at) VALUES (?,?,?,?) ON CONFLICT(model_id) DO UPDATE SET source_hash=excluded.source_hash,note=excluded.note,updated_at=excluded.updated_at').run(id,hash,JSON.stringify(note),new Date().toISOString());
  }
 };
}

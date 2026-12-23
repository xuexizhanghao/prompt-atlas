export function createBatchManager(store,ai,onSaved=()=>{}){
 let active=false,stopped=false;
 async function run(){
  if(active||stopped)return;
  active=true;
  try{
   while(!stopped){
    const item=store.claimBatch();if(!item)break;
    try{
     const existing=store.findDuplicate(item.input.text);
     if(existing){store.finishBatch(item.id,item.input);continue;}
     const parsed=await ai.parse(item.input.text);
     if(stopped)break;
     store.finishBatch(item.id,{...item.input,generated_title:parsed.title,fragments:parsed.fragments},parsed.warning||'');onSaved();
    }catch(e){if(!stopped)store.failBatch(item.id,e.message||'解析失败');}
   }
  }finally{active=false;}
 }
 function kick(){setImmediate(()=>run().catch(e=>console.error('Batch worker:',e.message)));}
 return {kick,stop(){stopped=true;},async drain(){await run();}};
}

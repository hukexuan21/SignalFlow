// Shared by the local UI tests. Never navigate to a fixed or production port.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";

export const py=process.platform==="win32"?".venv/Scripts/python.exe":".venv/bin/python";

export async function serve(folder,mode) {
  const cloud=mode==="web-cloud";
  assert(["run","web-cloud","reader"].includes(mode));
  assert(new RegExp("^reports/"+mode+"-[0-9]{10,19}$").test(folder));
  const child=spawn(py,["-X","utf8","-B",mode==="reader"?"tests/reader_fixture.py":"tests/isolated_web.py"],{
    env:{...process.env,SF_DATA:folder,SF_TEST:cloud?"":"1",SF_WATCH:"",SF_DRIVE_ROOT:"",SF_MODEL_URL:"",SF_MODEL_NAME:""},
    stdio:["pipe","pipe","inherit"],windowsHide:true
  });
  async function close(){
    if(child.exitCode!==null){
      assert.equal(child.exitCode,0);
      return;
    }
    const closed=once(child,"exit",{signal:AbortSignal.timeout(16000)});
    child.stdin.end();
    const [code]=await closed;
    assert.equal(code,0);
  }
  try {
    const first=String((await once(child.stdout,"data",{signal:AbortSignal.timeout(18000)}))[0]).trim();
    assert.match(first,/^PORT [0-9]+$/);
    const base="http://127.0.0.1:"+first.split(" ")[1];
    assert.notEqual(new URL(base).port,"8765");
    for(let i=0;i<120;i++){
      if(child.exitCode!==null)throw Error("Isolated server stopped");
      try {
        const ping=await fetch(base+"/api/overview?home=true",{signal:AbortSignal.timeout(1800)});
        if(ping.ok){
          await ping.arrayBuffer();
          return {base,close};
        }
      } catch {}
      await delay(150);
    }
    throw Error("Isolated server did not become ready");
  } catch(e) {
    await close();
    throw e;
  }
}

export async function localOnly(page,base,errors) {
  await page.route("**/*",route=>{
    if(new URL(route.request().url()).origin===base) return route.continue();
    errors.push("Unexpected external request from "+route.request().resourceType());
    return route.abort();
  });
}

import test from "node:test";
import assert from "node:assert/strict";
import { accepts } from "../ui/filters.js";
import { enrich } from "../ui/metadata.js";

const title = { slug:"series", rating:8, votes:250, tags:["Меха","Китайское 3D"], kind:"Сериал" };

test("Фильтры включают границу рейтинга и числа голосов",()=>{
  assert.ok(accepts(title,{rating:8,votes:250},new Set()));
  for (const f of [{rating:8.1},{votes:251},{exclude:" спорт, МЕХА "},{chinese:true}])
    assert.equal(accepts(title,f,new Set()),false);
  assert.equal(accepts(title,{},new Set(["series"])),false);
});

test("Исключения зависят от явных признаков",()=>{
  const flags={children:true,japan:true,short:true,special:true,soon:true};
  assert.ok(accepts({slug:"unknown"},flags,new Set()));
  for (const row of [{tags:["Детское"]},{tags:["Не японское"]},{kind:"Спешл"},{kind:"Малометражный сериал"},{state:"announcement"}])
    assert.equal(accepts(row,flags,new Set()),false);
});

test("При совпадении имён связываются только явные ID, повторные запросы объединяются",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async path=>{
    assert.equal(path,"/api/shiki?ids=20");
    return Response.json([{id:"20",russian:"Наруто",score:8,scoresStats:[{count:12},{count:4}]}]);
  });
  const a={shiki:20,name:"Naruto",slug:"tv-1"};
  const b={name:"Naruto",slug:"tv-2"};
  await Promise.all([enrich([a,b]),enrich([a])]);
  assert.equal(fetch.mock.callCount(),1);
  assert.equal(a.name,"Наруто");
  assert.equal(a.votes,16);
  assert.equal(a.slug,"tv-1");
  assert.equal(b.name,"Naruto");
});

test("При ошибке Шикимори сохраняется исходная карточка",async t=>{
  t.mock.method(globalThis,"fetch",async()=>{throw Error("offline");});
  const a={shiki:410,name:"Оригинал"};
  await enrich([a]);
  assert.deepEqual(a,{shiki:410,name:"Оригинал"});
});

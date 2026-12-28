import test from "node:test";
import assert from "node:assert/strict";
import { accepts } from "../ui/filters.js";
import { backdrop, enrich, refreshPosters } from "../ui/metadata.js";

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

test("Старая запись истории получает оригинал из трендов без потери прогресса", async t => {
  const poster = "https://shikimori.io/steel.jpeg";
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json([{id:"61469", poster:{originalUrl:poster}}]));
  const trend = {slug:"steel", shiki:61469, poster:"big"};
  await enrich([trend]);
  const history = {slug:"steel", poster:"medium", episode:"12", position:134, dubbing:"Studio"};
  await refreshPosters([history], new AbortController().signal);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(history.poster, poster);
  assert.equal(history.poster, trend.poster);
  assert.equal(history.episode, "12");
  assert.equal(history.position, 134);
  assert.equal(history.dubbing, "Studio");
});

test("Постер другого сезона не заменяет обложку в истории", async t => {
  t.mock.method(globalThis, "fetch", async () => Response.json({title:{slug:"other", poster:"wrong"}}));
  const history = {slug:"season-two", poster:"saved"};
  await refreshPosters([history], new AbortController().signal);
  assert.equal(history.poster, "saved");
});

test("Фон перебирает уникальные кадры и поддерживает пустую галерею", () => {
  const frames = ["a","a","b","c"];
  const cycle = Array.from({length:4}, () => backdrop("steel", frames));
  assert.equal(new Set(cycle.slice(0,3)).size, 3);
  assert.equal(cycle[0],cycle[3]);
  assert.equal(backdrop("empty", [], "poster"),"poster");
});

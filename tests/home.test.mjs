import test from "node:test";
import assert from "node:assert/strict";
import { labels, sections, weeklyTop } from "../ui/home-layout.js";
import { nextEpisode, resumeNote } from "../ui/resume.js";

test("Порядок разделов сохраняется, неизвестные и повторяющиеся записи отбрасываются",()=>{
  const result = sections([{id:"weekly",enabled:false},{id:"recent"},{id:"weekly"},{id:"old"}]);
  assert.deepEqual(result.slice(0,2),[{id:"weekly",enabled:false},{id:"recent",enabled:true}]);
  assert.equal(result.length,Object.keys(labels).length);
  assert.deepEqual(sections(null),sections([]));
  assert.ok(sections(result.map(row=>({...row,enabled:false}))).every(row=>!row.enabled));
});

test("Топ за семь дней исключает будущие серии, старые выпуски и тайтлы без рейтинга",()=>{
  const now=1_800_000_000;
  const rows=[
    {previous:now+1,rating:10},{previous:now-604800,rating:10},{previous:now,rating:null},
    {previous:now-604799,rating:9,votes:100},{previous:now,rating:9,votes:200},
    ...Array.from({length:12},(_,i)=>({previous:now-i,rating:8-i/10,votes:250})),
  ];
  const top = weeklyTop(rows,now);
  assert.equal(top.length,10);
  assert.equal(top[0].votes,200);
  assert.equal(top[1].votes,100);
  assert.equal(top[9].rank,10);
  assert.ok(top.every(item=>item.rating<=9 && item.rating>0));
  assert.ok(rows.every(item=>!("rank" in item)));
});

test("Завершённая серия продолжает просмотр со следующего доступного номера",()=>{
  const saved={episode:"4",completed:true,position:0,duration:1420,dubbing:"NDA",following:"6"};
  const next=nextEpisode(saved,["1","4","6"]);
  assert.equal(next.episode,"6");
  assert.equal(next.position,0);
  assert.equal(next.duration,0);
  assert.equal(next.dubbing,"NDA");
  assert.equal(next.completed,false);
  assert.equal(saved.episode,"4");
  assert.match(resumeNote(saved),/Серия 6/);
});

test("Финал, пауза, пропавшая серия и отсутствие истории не вызывают ложный переход",()=>{
  const paused={episode:"1",position:132,duration:1450};
  assert.equal(nextEpisode(paused,["1","2"]),paused);
  assert.match(resumeNote(paused),/2:12/);
  const end={...paused,completed:true};
  assert.equal(nextEpisode(end,["1"]),end);
  assert.equal(nextEpisode(end,["2","3"]),end);
  assert.equal(nextEpisode(undefined,[]),undefined);
  assert.equal(nextEpisode({...paused,position:1450},["1","2"]).episode,"2");
});

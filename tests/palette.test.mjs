import test from "node:test";
import assert from "node:assert/strict";
import { changeColor, editable, lowContrast, readPalette, resolvePalette } from "../ui/palette.js";

const base = Object.freeze({
  canvas:"#131313", surface:"#212121", raised:"#353535", line:"#484848",
  text:"#f2f2f2", muted:"#cbcbcb", accent:"#dcdcdc", ink:"#0e0e0e",
});

test("Все шесть ручных цветов переживают сохранение, исходная палитра не меняется",()=>{
  let state = {manual:false,base,edits:{}};
  assert.equal(Object.keys(editable).length,6);
  for (const role of Object.keys(editable)) state = changeColor(state,role,"#876543");
  assert.equal(state.manual,true);
  const loaded = readPalette(JSON.stringify(state));
  for (const role of Object.keys(editable)) assert.equal(resolvePalette(loaded)[role],"#876543");
  assert.deepEqual(resolvePalette({...loaded,edits:{}}),base);
  assert.deepEqual(readPalette(JSON.stringify({...state,manual:false})).edits,state.edits);
});

test("Возврат к цвету из фото убирает только его правку",()=>{
  let state = changeColor({base,edits:{}},"accent","#112233");
  state = changeColor(state,"muted","#8099aa");
  state = changeColor(state,"accent",base.accent);
  assert.deepEqual(state.edits,{muted:"#8099aa"});
  assert.equal(resolvePalette(state).accent,base.accent);
});

test("В хранилище принимаются только ожидаемые роли и шестизначные цвета",()=>{
  for (const raw of ["", "null", "{}", JSON.stringify({base:{...base,line:"red"}})]) assert.equal(readPalette(raw),null);
  const state = readPalette(JSON.stringify({base,edits:{unknown:"#abcdef",ink:"#ffffff",accent:"url(x)",muted:"#321321"}}));
  assert.deepEqual(state.edits,{muted:"#321321"});
  assert.equal(changeColor(state,"accent","#12"),state);
});

test("Редактор предупреждает о низком контрасте и подбирает надпись на кнопке",()=>{
  assert.equal(lowContrast(base),false);
  const dark = resolvePalette({base,edits:{accent:"#000000"}});
  assert.equal(dark.ink,"#ffffff");
  assert.equal(lowContrast(dark),true);
  const light = resolvePalette({base,edits:{surface:"#ffffff"}});
  assert.equal(light.text,"#000000");
});

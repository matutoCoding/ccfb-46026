// ============================================================
// 引擎自检(Node):不依赖 DOM / three.js
// 运行:npx esbuild src/test/engineCheck.ts --bundle --platform=node --format=esm | node
// ============================================================

import { buildSeedBundle } from '../data/seed';
import { evaluateScenario, assertDeterministic } from '../core/scenario';
import { computeReport, summarize } from '../core/photometry';
import { deriveSeats } from '../core/geometry';
import { buildControllerFile, buildTimelineCsv } from '../core/exporter';

let failures = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.error(`  ✗ ${name} ${detail}`);
  }
}

const seed = buildSeedBundle();
console.log(`种子数据: ${seed.aircraft.length} 机型 / ${seed.luminaires.length} 灯具 / ${seed.scenarios.length} 情景`);
check('两个机型分别为单/双通道',
  seed.aircraft[0].aisleCount === 1 && seed.aircraft[1].aisleCount === 2);
check('灯具数在 shader 上限内', seed.luminaires.length < 256);

for (const scn of seed.scenarios) {
  const ac = seed.aircraft.find((a) => a.id === scn.aircraftId)!;
  const layout = seed.layouts.find((l) => l.aircraftId === ac.id)!;
  const lums = seed.luminaires.filter((l) => l.aircraftId === ac.id);
  const seats = deriveSeats(layout, seed.seatSpecs);
  console.log(`\n[${ac.name}] 灯具 ${lums.length} · 座椅 ${seats.length}`);

  // 1. 确定性:同 t 多次求值严格相等
  let det = true;
  for (const t of [0, 179.9, 180, 181, 330, 479, 480, 559.9, 600]) {
    if (!assertDeterministic(scn, lums, t)) det = false;
  }
  check('同 t 多次求值逐位一致', det);

  // 2. 乱序调用不影响结果(先求 t=500 再求 t=10)
  evaluateScenario(scn, lums, 500);
  const b = evaluateScenario(scn, lums, 10);
  const b2 = evaluateScenario(scn, lums, 10);
  check('求值与调用顺序无关', JSON.stringify(b) === JSON.stringify(b2));

  // 3. 渐变连续性:10ms 步进,亮度/颜色差量有界(无跳变)
  let maxLevelJump = 0;
  let maxColorJump = 0;
  let prev = evaluateScenario(scn, lums, 0);
  for (let t = 0.01; t <= scn.totalDurationSec; t += 0.01) {
    const cur = evaluateScenario(scn, lums, t);
    cur.luminaires.forEach((s, i) => {
      maxLevelJump = Math.max(maxLevelJump, Math.abs(s.level - prev.luminaires[i].level));
      for (let c = 0; c < 3; c++) {
        maxColorJump = Math.max(maxColorJump, Math.abs(s.colorLinear[c] - prev.luminaires[i].colorLinear[c]));
      }
    });
    prev = cur;
  }
  check(`亮度 10ms 增量有界 (<0.02),实测 ${maxLevelJump.toFixed(4)}`, maxLevelJump < 0.02);
  check(`颜色 10ms 增量有界 (<0.02),实测 ${maxColorJump.toFixed(4)}`, maxColorJump < 0.02);

  // 4. 关键帧边界处不跳变(边界两侧 1ms)
  const boundaryTimes = [...new Set(scn.keyframes.map((k) => k.timeSec))].filter((t) => t > 0 && t < 600);
  let boundaryOk = true;
  for (const t of boundaryTimes) {
    const x = evaluateScenario(scn, lums, t - 0.001);
    const y = evaluateScenario(scn, lums, t + 0.001);
    x.luminaires.forEach((s, i) => {
      if (Math.abs(s.level - y.luminaires[i].level) > 0.05) boundaryOk = false;
    });
  }
  check('关键帧边界两侧连续(多目标错峰 8s)', boundaryOk);

  // 5. level 始终在 [0,1],颜色分量有限
  let rangeOk = true;
  for (let t = 0; t <= 600; t += 3) {
    const st = evaluateScenario(scn, lums, t);
    for (const s of st.luminaires) {
      if (s.level < 0 || s.level > 1) rangeOk = false;
      if (s.colorLinear.some((c) => !Number.isFinite(c))) rangeOk = false;
    }
  }
  check('亮度始终在 [0,1],颜色全部有限', rangeOk);

  // 6. 航段状态正确
  check('t=0 为登机航段', evaluateScenario(scn, lums, 0).phaseId === 'boarding');
  check('t=400 为睡眠航段', evaluateScenario(scn, lums, 400).phaseId === 'sleep');
  check('t=500 为日出航段', evaluateScenario(scn, lums, 500).phaseId === 'sunrise');

  // 7. 睡眠段整体比巡航段暗(按额定通量加权的发光功率,而非裸 level 均值)
  //    取睡眠段开始 20s 后(t=350),此时向日出的渐变尚未明显拉起
  const cruise = evaluateScenario(scn, lums, 260);
  const sleep = evaluateScenario(scn, lums, 350);
  const lumById = new Map(lums.map((l) => [l.id, l]));
  const power = (st: typeof cruise) =>
    st.luminaires.reduce((acc, s) => acc + s.level * (lumById.get(s.luminaireId)?.lumens ?? 0), 0);
  check('睡眠段(350s)发光功率低于巡航段的 35%', power(sleep) < power(cruise) * 0.35,
    `sleep=${power(sleep).toFixed(0)} cruise=${power(cruise).toFixed(0)}`);
  // 睡眠段中所有灯具 level 都应处于低位
  const maxSleepLevel = Math.max(...sleep.luminaires.map((s) => s.level));
  check('睡眠段单灯最高亮度 ≤ 0.25', maxSleepLevel <= 0.25, `max=${maxSleepLevel.toFixed(3)}`);

  // 8. 照度报告可计算且达标率为有限值
  const state = evaluateScenario(scn, lums, 260);
  const report = computeReport(scn, ac, layout, lums, state.luminaires, seats, 260);
  const sum = summarize(report);
  check('阅读区测点数 = 座椅数', report.reading.length === seats.length);
  check('过道测点 > 0', report.aisle.length > 0);
  check('照度值全部为正有限数',
    [...report.reading, ...report.aisle].every((p) => Number.isFinite(p.lux) && p.lux >= 0));
  console.log(`    巡航 t=260: 阅读均值 ${sum.readingAvg.toFixed(0)} lux (达标率 ${(report.readingPassRate * 100).toFixed(0)}%) · 过道均值 ${sum.aisleAvg.toFixed(0)} lux`);

  const sleepState = evaluateScenario(scn, lums, 350);
  const sleepReport = computeReport(scn, ac, layout, lums, sleepState.luminaires, seats, 350);
  const sleepSum = summarize(sleepReport);
  check('睡眠段照度显著低于巡航段', sleepSum.readingAvg < sum.readingAvg);
  console.log(`    睡眠 t=400: 阅读均值 ${sleepSum.readingAvg.toFixed(0)} lux · 过道均值 ${sleepSum.aisleAvg.toFixed(0)} lux`);

  // 9. 报告确定性:同 t 两次结果一致
  const r1 = JSON.stringify(computeReport(scn, ac, layout, lums, state.luminaires, seats, 260));
  const r2 = JSON.stringify(computeReport(scn, ac, layout, lums, state.luminaires, seats, 260));
  check('照度报告可复现', r1 === r2);

  // 10. 导出文件确定性与结构
  const f1 = JSON.stringify(buildControllerFile(scn, ac, lums, 1));
  const f2 = JSON.stringify(buildControllerFile(scn, ac, lums, 1));
  const parsed = JSON.parse(f1);
  check('控制器文件两次导出逐字节一致', f1 === f2);
  check('指令表覆盖 0..总时长每秒一帧', parsed.timeline.length === scn.totalDurationSec + 1);
  check('每帧包含全部灯具状态', parsed.timeline[10].states.length === lums.length);
  check('CSV 导出非空', buildTimelineCsv(scn, lums, 5).split('\n').length > 10);
}

console.log(failures === 0 ? '\n全部自检通过 ✅' : `\n${failures} 项失败 ❌`);
if (failures > 0) process.exit(1);

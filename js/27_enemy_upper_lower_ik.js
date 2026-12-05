(function (global) {
  'use strict';

  const TacticalWarfare = global.TacticalWarfare;
  if (!TacticalWarfare) {
    throw new Error('27_enemy_upper_lower_ik.js requires 01_event_bus_state.js');
  }

  const Events = TacticalWarfare.Events || {};
  const EventBus = TacticalWarfare.EventBus;

  const DEG2RAD = Math.PI / 180.0;

  const IK_CONFIG = Object.freeze({
    standingShoulderY: 1.24,
    crouchShoulderY: 1.02,

    baseLowPelvisY: -0.06,
    crouchPelvisY: -0.22,
    slidePelvisY: -0.25,
    pelvisBobAmp: 0.036,
    pelvisSwayXAmp: 0.028,
    pelvisPushZAmp: 0.036,
    pelvisYawAmp: 0.115,
    pelvisRollAmp: 0.055,

    torsoForwardLeanBaseRad: -10.5 * DEG2RAD,
    torsoForwardLeanMoveRad: -12.0 * DEG2RAD,

    legSpreadHalfAngleRad: 16.0 * DEG2RAD,
    legTwistOutRad: 6.0 * DEG2RAD,

    cadenceBase: 3.40,
    cadenceSpeedGain: 1.95,
    crouchCadenceMult: 0.96,
    backwardCadenceMult: 0.96,
    backwardStrideScale: 0.85,
    crouchStrideScale: 0.88,

    // =========================================================================
    // Gather-First 純橫向戰術併步（高爆發、大幅度、零前進混合）
    // 後腳俐落拍齊前腳 (<10°) -> 短促站穩定格交接 -> 前腳大步外跨 -> 踩實推進
    // =========================================================================
    crabMinLateralSpeed: 0.16,
    crabLateralToForwardRatio: 0.35,
    crabForwardSwingScale: 0.0, // 純橫移嚴格禁止任何前進擺腿

    // 緊湊俐落節拍：單週期約 0.45s ~ 0.85s，快起快落不拖泥帶水
    crabStrideMetersMin: 0.62,
    crabStrideMetersMax: 1.02,
    crabMinPhaseRate: 5.20,
    crabMaxPhaseRate: 13.80,

    // 大跨距掃角與併步拍齊控制（雙腿張開可達 ±32°~±36°，拍齊嚴格 < 10°）
    crabMinMidlineClearanceRad: 0.5 * DEG2RAD,   // 單腳中線防交叉下限
    crabMinInterLegAngleRad: 4.5 * DEG2RAD,      // 雙腳最小安全夾角（防穿模）
    crabCloseGapMinDeg: 7.0,                     // 併步拍齊時最小夾角（度）
    crabCloseGapMaxDeg: 9.0,                     // 併步拍齊時最大夾角（度，嚴格 < 10°）
    crabLeadLiftMinRollRad: 0.8 * DEG2RAD,       // 前腳離地外跨時的最小外偏角
    crabStanceSweepRateRad: 44.0 * DEG2RAD,      // 支撐腳貼地每週期掃角（大幅拉開步幅）
    crabMaxSingleLegRollRad: 36.5 * DEG2RAD,     // 單腳最大外展角上限

    // 方向切換防抖（更敏銳的變向反應，同時避免零速附近抖動）
    crabDirSwitchSpeedThreshold: 0.20,
    crabDirSwitchCooldownSec: 0.09,

    // Phase 1 & 2：跟隨腳（後腳）爆發提膝內收拍齊、紮實踩地頓點、強力蹬地支撐
    crabTrailGatherThighRad: 0.44,               // 後腳併步時俐落大幅提膝
    crabTrailGatherKneeRad: -0.72,               // 後腳併步時乾脆折膝收腳
    crabTrailPlantThighRad: 0.12,                // 後腳拍齊踩實瞬間明確吃重屈髖
    crabTrailPlantKneeRad: -0.22,                // 後腳拍齊踩實瞬間紮實吸震頓點
    crabTrailPushThighRad: -0.18,                // 前腳外跨期間，後腳強勁蹬撐
    crabTrailPushKneeRad: 0.28,                  // 後腳蹬展推進力道

    // Phase 3 & 4：領先腳（前腳）待後腳拍齊站穩後大步外跨、落地重踩
    crabLeadStepOutThighRad: 0.48,               // 前腳外跨時大幅果斷抬腿
    crabLeadStepOutKneeRad: -0.68,               // 前腳外跨時俐落折膝發力
    crabLeadPlantThighRad: 0.14,                 // 前腳外跨落地明確屈髖吃重
    crabLeadPlantKneeRad: -0.24,                 // 前腳外跨落地紮實吸震
    crabLeadStanceDriveKneeRad: 0.10,            // 前腳支撐等後腳拍齊時的穩固撐力

    // 純橫向平面控制與上身水平鎖穩（零前後錯步、零前進推進）
    crabHipTurnYRad: 0.14,                       // 膝與足部順橫移方向微旋
    crabPelvisYawMaxRad: 0.18,                   // 下盤扭轉上限
    crabPelvisStepYawAmp: 0.055,                 // 併步與外跨時的發力扭轉
    crabUpperCounterYawRatio: 0.97,              // 上半身鎖穩瞄準線

    // 低重心壓低與明確的左右重心甩移
    crabBaseStanceDropY: -0.072,                 // 戰術低姿壓低重心
    crabGeoSpanDropAmp: 0.058,                   // 雙腳大幅張開時的幾何下沉
    crabPelvisPlantDropAmp: 0.036,               // 踩地瞬間紮實重量頓點
    crabTransferDipAmp: 0.024,                   // Phase 2 拍齊交接時的重心頓沉
    crabPelvisSwayAmp: 0.092,                    // 重心果斷於兩支撐腳之間橫移切換
    crabPelvisRollAmp: 0.046,                    // 蹬跨發力時的骨盆側傾
    crabAccelBankAmp: 0.042,                     // 啟停變向時的慣性側壓
    crabPelvisLeanExtraRad: -4.8 * DEG2RAD,      // 橫移時低姿前壓

    thighBaseRad: 48.0 * DEG2RAD,
    thighMoveBiasRad: 4.0 * DEG2RAD,
    thighPushBackRad: 86.0 * DEG2RAD,
    thighSwingAmpRad: 36.0 * DEG2RAD,

    kneeAngleRad: -44.0 * DEG2RAD,
    kneePushExtendRad: 42.0 * DEG2RAD,
    kneeSwingAddRad: -38.0 * DEG2RAD,

    ankleBaseRad: 42.0 * DEG2RAD,
    crouchHipDelta: 8.0 * DEG2RAD,
    crouchKneeDelta: -4.0 * DEG2RAD,
    crouchAnkleDelta: -3.0 * DEG2RAD,

    fireKickImpulse: 0.10,
    fireKickDecay: 20.0,
    flinchDecay: 15.0,
    flinchPitchCap: 0.18,
    flinchYawCap: 0.15,
    flinchRollCap: 0.12
  });

  function clampNum(val, min, max) {
    if (typeof val !== 'number' || Number.isNaN(val)) return min;
    if (val < min) return min;
    if (val > max) return max;
    return val;
  }

  function lerpNum(a, b, t) {
    return a + (b - a) * t;
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function expAlpha(rate, dt) {
    const r = Math.max(0.001, rate);
    const d = clampNum(dt, 0.0001, 0.1);
    return 1.0 - Math.exp(-r * d);
  }

  function smoothstep01(edge0, edge1, x) {
    const span = edge1 - edge0;
    if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
    const n = clampNum((x - edge0) / span, 0.0, 1.0);
    return n * n * (3.0 - 2.0 * n);
  }

  /**
   * 俐落爆發曲線（快起、精準煞停）：
   * 起動瞬間迅速推進，末尾平順剎鎖到位，消除拖泥帶水感。
   */
  function snappyStep01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0) return 0.0;
    if (x >= 1.0) return 1.0;
    const warped = Math.pow(x, 0.66);
    return warped * warped * (3.0 - 2.0 * warped);
  }

  /**
   * 俐落抬腿曲線：起腳瞬間迅速離地、前段到達高點、收尾乾脆落地。
   */
  function snappyLift01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0 || x >= 1.0) return 0.0;
    const s = Math.sin(Math.pow(x, 0.76) * Math.PI);
    return Math.pow(Math.max(0.0, s), 0.72);
  }

  /**
   * 踩實衝擊曲線：落地瞬間迅速吃重（峰值靠前），隨後俐落回彈。
   */
  function snappyImpact01(t) {
    const x = clampNum(t, 0.0, 1.0);
    if (x <= 0.0 || x >= 1.0) return 0.0;
    return Math.sin(Math.pow(x, 0.52) * Math.PI);
  }

  /**
   * 產生單一步態週期的真人微誤差：
   * 維持每步大跨距與俐落感，同時保有自然落點微差。
   */
  function createHumanCrabStepVariation() {
    return {
      closeGapDeg: randRange(IK_CONFIG.crabCloseGapMinDeg, IK_CONFIG.crabCloseGapMaxDeg),
      strideScale: randRange(0.95, 1.07),
      liftScale: randRange(0.93, 1.10),
      tempoScale: randRange(0.95, 1.06),
      holdOffset: randRange(-0.012, 0.012)
    };
  }

  function computeCompactStepDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving || loc.isCrab || st.moveBlend <= 0.01) {
      return 0.0;
    }

    const speedNorm = clampNum(loc.speed / 3.0, 0.68, 1.55);
    let cadence = IK_CONFIG.cadenceBase + speedNorm * IK_CONFIG.cadenceSpeedGain;

    if (loc.isBackward) {
      cadence *= IK_CONFIG.backwardCadenceMult;
    } else if (loc.isCrouching) {
      cadence *= IK_CONFIG.crouchCadenceMult;
    }

    const briskEntryFactor = 0.96 + 0.04 * st.moveBlend;
    return cadence * dt * briskEntryFactor;
  }

  /**
   * 純橫向距離驅動相位推進器（僅受 rightSpeed 驅動，完全排除前進速度）。
   */
  function computeGroundedCrabPhaseDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving) {
      return 0.0;
    }

    const absLat = Math.abs(loc.rightSpeed);
    if (absLat < 0.06) {
      return 0.0;
    }

    const speedT = clampNum((absLat - 0.35) / 2.40, 0.0, 1.0);
    const strideMeters = lerpNum(IK_CONFIG.crabStrideMetersMin, IK_CONFIG.crabStrideMetersMax, speedT)
      * (1.0 - 0.12 * st.crouchBlend);

    const tempoScale = st.crabStepVar ? st.crabStepVar.tempoScale : 1.0;
    const rawRate = (absLat / Math.max(0.55, strideMeters)) * Math.PI * 2.0 * tempoScale;
    const clampedRate = clampNum(rawRate, IK_CONFIG.crabMinPhaseRate, IK_CONFIG.crabMaxPhaseRate);
    return clampedRate * dt;
  }

  /**
   * Gather-First 純橫向戰術併步（零前進分量、大跨距、快收快跨）：
   *
   * 1. Phase 1 — 後腳爆發內收拍齊 [0.00, 0.28)：
   *    - 領先腳穩踩地面線性鎖地掃過。
   *    - 跟隨腳果斷提膝折腿，從 ~-33° 俐落拍至領先腳旁（雙腳夾角 7.0°~9.0° < 10°）。
   * 2. Phase 2 — 拍齊定格與重心交接 [0.28, 0.41 ± 0.012)：
   *    - 雙腳同時鎖地等速移動，全程維持 < 10° 不分開。
   *    - 重心從領先腳果斷切向跟隨腳，帶出明確的重量頓點。
   * 3. Phase 3 — 前腳大幅外跨 [0.41, 0.70)：
   *    - 確認跟隨腳接管重心後，領先腳大幅抬腿外展跨出至 +31°~+36°。
   *    - 跟隨腳強勁釘地蹬推。
   * 4. Phase 4 — 前腳踩實站穩 [0.70, 1.00)：
   *    - 領先腳重踩吸震並接回重心，無縫銜接下一輪「後腳拍齊」。
   */
  function computeGatherFirstCrabCycle(
    crabPhase,
    rightDir,
    speedScale,
    crouchBlend,
    lateralAccel,
    baseThigh,
    baseKnee,
    stepVar
  ) {
    const twoPi = Math.PI * 2.0;
    const u = (((crabPhase / twoPi) % 1.0) + 1.0) % 1.0;
    const dir = rightDir >= 0.0 ? 1.0 : -1.0;

    const sv = stepVar || {
      closeGapDeg: 8.0,
      strideScale: 1.0,
      liftScale: 1.0,
      tempoScale: 1.0,
      holdOffset: 0.0
    };

    const amp = clampNum(speedScale, 0.88, 1.24) * (1.0 - 0.10 * crouchBlend);

    const GATHER_END = 0.28;
    const HOLD_END = clampNum(0.41 + sv.holdOffset, 0.395, 0.425);
    const STEPOUT_END = 0.70;

    const holdDur = HOLD_END - GATHER_END;
    const leadStanceDur = (1.0 - STEPOUT_END) + HOLD_END;
    const trailStanceDur = 1.0 - GATHER_END;

    // -------------------------------------------------------------------------
    // 大跨距鎖地掃角求解：
    // 同時保證：
    //   1) Phase 2 全程夾角 === closeGapRad (7°~9° < 10°) 且不越過中線
    //   2) Phase 1/3 單側步幅充分拉開至 ~30°~36°（不會被中線夾角鎖死）
    //   3) 全週期所有相位交界零跳變
    // -------------------------------------------------------------------------
    const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
    const closeGapRad = clampNum(sv.closeGapDeg, 7.0, 9.0) * DEG2RAD;
    const maxLeadAtGather = Math.max(minClear + 1.0 * DEG2RAD, closeGapRad - minClear);

    const rawSweepRate = IK_CONFIG.crabStanceSweepRateRad * amp * sv.strideScale;
    const maxRateByHold = (maxLeadAtGather - minClear) / Math.max(0.08, holdDur);
    const maxRateBySpan = (IK_CONFIG.crabMaxSingleLegRollRad - minClear)
      / Math.max(0.55, Math.max(leadStanceDur, trailStanceDur));
    const effectiveRate = clampNum(rawSweepRate, 26.0 * DEG2RAD, Math.min(maxRateByHold, maxRateBySpan));

    const holdDrift = effectiveRate * holdDur;
    const leadStepStart = Math.min(
      maxLeadAtGather - holdDrift,
      Math.max(minClear, IK_CONFIG.crabLeadLiftMinRollRad)
    );
    const leadAtGather = leadStepStart + holdDrift;
    const leadLand = leadStepStart + effectiveRate * leadStanceDur;
    const trailAtGather = leadAtGather - closeGapRad;
    const trailOuter = trailAtGather - effectiveRate * trailStanceDur;

    // -------------------------------------------------------------------------
    // 1. 跟隨腳（Trailing Leg，位於 -dir 側）：快收拍齊 -> 站穩吃重 -> 強蹬支撐
    // -------------------------------------------------------------------------
    let trailDirRoll = trailAtGather;
    let trailLift = 0.0;
    let trailPlantImpact = 0.0;
    let trailPushActive = 0.0;
    let trailThighDelta = 0.0;
    let trailShinDelta = 0.0;
    let trailHipTwistExtra = 0.0;

    if (u < GATHER_END) {
      // Phase 1：爆發提膝，俐落拍齊至領先腳旁
      const swT = u / GATHER_END;
      const gatherT = snappyStep01(swT);
      trailDirRoll = lerpNum(trailOuter, trailAtGather, gatherT);
      trailLift = snappyLift01(swT) * sv.liftScale;

      // 銜接上一輪末段蹬撐的快速釋放，確保跨 u=0/1 零跳變
      const pushRelease = 1.0 - smoothstep01(0.0, 0.18, swT);
      trailPushActive = pushRelease;

      trailThighDelta = IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        + IK_CONFIG.crabTrailPushThighRad * pushRelease * amp;

      trailShinDelta = IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp
        + IK_CONFIG.crabTrailPushKneeRad * pushRelease * amp;

      trailHipTwistExtra = dir * lerpNum(0.06, 0.0, gatherT) * amp;
    } else {
      // Phase 2、3、4：拍齊踩實並等速鎖地，強勁支撐領先腳外跨
      const trailStanceU = u - GATHER_END;
      const stT = clampNum(trailStanceU / trailStanceDur, 0.0, 1.0);
      trailDirRoll = trailAtGather - effectiveRate * trailStanceU;

      // Phase 2 拍齊重踩吸震頓點
      const plantEndT = clampNum((holdDur * 0.92) / trailStanceDur, 0.14, 0.24);
      if (stT < plantEndT) {
        trailPlantImpact = snappyImpact01(stT / plantEndT);
      }

      // Phase 3 前腳外跨期間，後腳果斷釘地蹬撐
      const pushStartT = clampNum((holdDur * 0.82) / trailStanceDur, 0.13, 0.22);
      trailPushActive = snappyStep01((stT - pushStartT) / Math.max(0.08, 0.88 - pushStartT));

      trailThighDelta = IK_CONFIG.crabTrailPlantThighRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushThighRad * trailPushActive * amp;

      trailShinDelta = IK_CONFIG.crabTrailPlantKneeRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushKneeRad * trailPushActive * amp;

      trailHipTwistExtra = dir * 0.06 * trailPushActive * amp;
    }

    // -------------------------------------------------------------------------
    // 2. 領先腳（Leading Leg，位於 +dir 側）：鎖地等拍齊 -> 大步爆發外跨 -> 重踩站穩
    // -------------------------------------------------------------------------
    let leadDirRoll = leadLand;
    let leadLift = 0.0;
    let leadPlantImpact = 0.0;
    let leadThighDelta = 0.0;
    let leadShinDelta = 0.0;
    let leadHipTwistExtra = 0.0;

    if (u >= HOLD_END && u < STEPOUT_END) {
      // Phase 3：後腳已接管重心，領先腳大幅果斷向外側跨出
      const swT = (u - HOLD_END) / (STEPOUT_END - HOLD_END);
      const reachT = snappyStep01(swT);
      leadDirRoll = lerpNum(leadStepStart, leadLand, reachT);
      leadLift = snappyLift01(swT) * sv.liftScale;

      // 落地前瞬間展膝鎖定落點（增強俐落踢出感）
      const reachSnap = smoothstep01(0.50, 0.82, swT) * (1.0 - smoothstep01(0.84, 1.0, swT));

      leadThighDelta = IK_CONFIG.crabLeadStepOutThighRad * leadLift * amp;
      leadShinDelta = IK_CONFIG.crabLeadStepOutKneeRad * leadLift * amp
        + 0.14 * reachSnap * amp;

      leadHipTwistExtra = -dir * 0.08 * reachT * amp;
    } else {
      // Phase 4 落地重踩 [0.70, 1.00) + Phase 1 & 2 等速鎖地 [0.00, HOLD_END)
      const leadStanceU = u >= STEPOUT_END ? (u - STEPOUT_END) : (u + (1.0 - STEPOUT_END));
      const stT = clampNum(leadStanceU / leadStanceDur, 0.0, 1.0);
      leadDirRoll = leadLand - effectiveRate * leadStanceU;

      // 外跨落地吸震頓點
      if (stT < 0.24) {
        leadPlantImpact = snappyImpact01(stT / 0.24);
      }

      const supportArc = Math.sin(smoothstep01(0.18, 0.96, stT) * Math.PI);

      leadThighDelta = IK_CONFIG.crabLeadPlantThighRad * leadPlantImpact * amp
        - 0.06 * supportArc * amp;

      leadShinDelta = IK_CONFIG.crabLeadPlantKneeRad * leadPlantImpact * amp
        + IK_CONFIG.crabLeadStanceDriveKneeRad * supportArc * amp;

      leadHipTwistExtra = -dir * lerpNum(0.08, 0.0, stT) * amp;
    }

    // -------------------------------------------------------------------------
    // 3. 轉換為左右腿骨骼目標值 + 防穿模保險（保留 <10° 拍齊空間）
    // -------------------------------------------------------------------------
    const baseHipTurnY = -dir * IK_CONFIG.crabHipTurnYRad * amp;

    const leadMotion = {
      targetRollZ: dir * leadDirRoll,
      thighRotX: baseThigh + leadThighDelta,
      shinRotX: baseKnee + leadShinDelta,
      hipTwistDeltaY: baseHipTurnY + leadHipTwistExtra
    };

    const trailMotion = {
      targetRollZ: dir * trailDirRoll,
      thighRotX: baseThigh + trailThighDelta,
      shinRotX: baseKnee + trailShinDelta,
      hipTwistDeltaY: baseHipTurnY + trailHipTwistExtra
    };

    const leftLeg = dir > 0.0 ? trailMotion : leadMotion;
    const rightLeg = dir > 0.0 ? leadMotion : trailMotion;

    leftLeg.targetRollZ = Math.min(-minClear, leftLeg.targetRollZ);
    rightLeg.targetRollZ = Math.max(minClear, rightLeg.targetRollZ);

    const minInterAngle = IK_CONFIG.crabMinInterLegAngleRad;
    const currentInterAngle = rightLeg.targetRollZ - leftLeg.targetRollZ;
    if (currentInterAngle < minInterAngle) {
      const pad = (minInterAngle - currentInterAngle) * 0.5;
      leftLeg.targetRollZ -= pad;
      rightLeg.targetRollZ += pad;
    }

    // -------------------------------------------------------------------------
    // 4. 果斷的骨盆重心橫移與踩地頓點（純橫向，pelvisPushZ 嚴格為 0）
    // -------------------------------------------------------------------------
    const legSpan = Math.abs(rightLeg.targetRollZ - leftLeg.targetRollZ);
    const geoSpanDrop = -IK_CONFIG.crabGeoSpanDropAmp * smoothstep01(0.14, 0.95, legSpan);

    const impactDrop = -IK_CONFIG.crabPelvisPlantDropAmp * (leadPlantImpact * 0.90 + trailPlantImpact) * amp;
    const transferDip = -IK_CONFIG.crabTransferDipAmp * trailPlantImpact * amp;
    const pelvisBobY = IK_CONFIG.crabBaseStanceDropY + geoSpanDrop + impactDrop + transferDip;

    // 明確重心切換：
    // Phase 1 後腳內收 -> 重心穩壓領先腳 (+1.0)
    // Phase 2 拍齊定格 -> 重心俐落切至跟隨腳 (+1.0 -> -0.88)
    // Phase 3 前腳外跨 -> 重心穩壓跟隨腳 (-0.88)
    // Phase 4 前腳踩實 -> 重心果斷交回領先腳 (-0.88 -> +1.0)
    let weightOnLead = 1.0;
    const transferStart = GATHER_END - 0.015;
    const transferEnd = HOLD_END - 0.015;
    const returnStart = STEPOUT_END - 0.015;
    const returnEnd = 0.85;

    if (u < transferStart) {
      weightOnLead = 1.0;
    } else if (u < transferEnd) {
      weightOnLead = lerpNum(1.0, -0.88, snappyStep01((u - transferStart) / Math.max(0.01, transferEnd - transferStart)));
    } else if (u < returnStart) {
      weightOnLead = -0.88;
    } else if (u < returnEnd) {
      weightOnLead = lerpNum(-0.88, 1.0, snappyStep01((u - returnStart) / Math.max(0.01, returnEnd - returnStart)));
    } else {
      weightOnLead = 1.0;
    }

    const pelvisSwayX = dir * IK_CONFIG.crabPelvisSwayAmp * weightOnLead * amp;

    const accelBank = clampNum(-lateralAccel * 0.009, -IK_CONFIG.crabAccelBankAmp, IK_CONFIG.crabAccelBankAmp);
    const gaitRoll = -dir * IK_CONFIG.crabPelvisRollAmp
      * (trailPushActive * 0.55 - leadPlantImpact * 0.60 + trailPlantImpact * 0.45)
      * amp;
    const pelvisRollZ = gaitRoll + accelBank;

    const pelvisYawDelta = -dir * IK_CONFIG.crabPelvisStepYawAmp
      * (trailPushActive * 0.60 - trailLift * 0.35 - leadPlantImpact * 0.35)
      * amp;

    // 純橫移嚴格禁止任何 Z 軸前推
    const pelvisPushZ = 0.0;

    return {
      left: leftLeg,
      right: rightLeg,
      pelvisSwayX: pelvisSwayX,
      pelvisBobY: pelvisBobY,
      pelvisRollZ: pelvisRollZ,
      pelvisYawDelta: pelvisYawDelta,
      pelvisPushZ: pelvisPushZ
    };
  }

  function ensureSegmentedLegRig(soldier, sidePrefix) {
    if (!soldier) {
      return { thigh: null, shin: null };
    }
    if (sidePrefix === 'Left') {
      return {
        thigh: soldier.leftThighGroup || soldier.leftLegPivot || null,
        shin: soldier.leftShinGroup || soldier.leftKneePivot || null
      };
    }
    return {
      thigh: soldier.rightThighGroup || soldier.rightLegPivot || null,
      shin: soldier.rightShinGroup || soldier.rightKneePivot || null
    };
  }

  function resolveUpperBodyPivot(soldier) {
    if (!soldier) return null;
    return soldier.upperBodyPivot
      || soldier.torsoPivot
      || soldier.chestPivot
      || soldier.spinePivot
      || soldier.upperBodyGroup
      || soldier.torsoGroup
      || soldier.chestGroup
      || null;
  }

  function sampleGaitCycle(phase) {
    const twoPi = Math.PI * 2.0;
    const u = (((phase / twoPi) % 1.0) + 1.0) % 1.0;

    const isStance = u < 0.5;
    const stanceT = isStance ? u * 2.0 : 1.0;
    const swingT = !isStance ? (u - 0.5) * 2.0 : 0.0;

    const heelStrike = 1.0 - smoothstep01(0.0, 0.05, stanceT);
    const footRoll = smoothstep01(0.0, 0.18, stanceT) * (1.0 - smoothstep01(0.78, 0.95, stanceT));
    const toePush = smoothstep01(0.0, 0.95, stanceT);

    const tightenedSwing = smoothstep01(0.0, 0.96, swingT);
    const swingArc = Math.pow(Math.sin(tightenedSwing * Math.PI), 0.78);
    const rearProbe = smoothstep01(0.0, 0.95, swingT);

    return {
      isStance: isStance,
      stanceT: stanceT,
      swingT: swingT,
      heelStrike: heelStrike,
      footRoll: footRoll,
      toePush: toePush,
      swingArc: swingArc,
      rearProbe: rearProbe
    };
  }

  class EnemyUpperLowerIKSystem {
    constructor() {
      this.initialized = false;
      this.soldierManager = null;
      this._states = new Map();
      this._unsubs = [];
    }

    initialize(options) {
      const opts = options || {};
      this.soldierManager = opts.soldierManager || TacticalWarfare.EnemySoldierMesh || null;
      if (!this.initialized) {
        this._bindEvents();
        this.initialized = true;
      }
      return this;
    }

    init(options) {
      return this.initialize(options);
    }

    _bindEvents() {
      if (!EventBus || !Events) return;

      if (Events.ENEMY_HIT) {
        this._unsubs.push(
          EventBus.on(Events.ENEMY_HIT, (payload) => {
            const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
            if (!id) return;
            const dmg = payload && typeof payload.damage === 'number' ? payload.damage : 25.0;
            const amt = clampNum(dmg / 50.0, 0.2, 1.25);
            const side = payload && payload.hitDir && typeof payload.hitDir.x === 'number'
              ? clampNum(payload.hitDir.x, -1.0, 1.0)
              : 0.0;
            this.triggerHitFlinch(id, amt, side);
          })
        );
      }

      if (Events.ENEMY_KILL) {
        this._unsubs.push(
          EventBus.on(Events.ENEMY_KILL, (payload) => {
            const id = payload && (payload.enemyId || (payload.enemy && payload.enemy.id));
            if (id) this._states.delete(id);
          })
        );
      }

      if (Events.GAME_RESET) {
        this._unsubs.push(
          EventBus.on(Events.GAME_RESET, () => {
            this._states.clear();
          })
        );
      }
    }

    _getState(id) {
      let st = this._states.get(id);
      if (!st) {
        const initVar = createHumanCrabStepVariation();
        st = {
          phase: Math.random() * Math.PI * 2.0,
          crabPhase: 0.0,
          crabCycleIndex: 0,
          crabDir: 1.0,
          crabDirCooldown: 0.0,
          crabStepVar: Object.assign({}, initVar),
          crabStepVarTarget: Object.assign({}, initVar),
          wasCrabbing: false,
          prevRightSpeed: 0.0,
          smoothedLateralAccel: 0.0,
          idleBreathPhase: Math.random() * Math.PI * 2.0,
          moveBlend: 0.0,
          crouchBlend: 0.0,
          slideBlend: 0.0,
          forwardBlend: 0.0,
          backwardBlend: 0.0,
          crabBlend: 0.0,
          appliedPelvisYaw: 0.0,
          appliedPelvisRoll: 0.0,
          fireKick: 0.0,
          flinchPitch: 0.0,
          flinchYaw: 0.0,
          flinchRoll: 0.0
        };
        this._states.set(id, st);
      }
      return st;
    }

    triggerEnemyFireKick(soldierId, intensity) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 1.0, 0.3, 1.6);
      st.fireKick = clampNum(st.fireKick + IK_CONFIG.fireKickImpulse * mag, 0.0, 0.22);
    }

    triggerHitFlinch(soldierId, intensity, dirSign) {
      if (!soldierId) return;
      const st = this._getState(soldierId);
      const mag = clampNum(typeof intensity === 'number' ? intensity : 0.65, 0.15, 1.25);
      const side = typeof dirSign === 'number' ? clampNum(dirSign, -1.0, 1.0) : 0.0;

      st.flinchPitch = clampNum(st.flinchPitch + IK_CONFIG.flinchPitchCap * mag, -IK_CONFIG.flinchPitchCap, IK_CONFIG.flinchPitchCap);
      st.flinchYaw = clampNum(st.flinchYaw + side * IK_CONFIG.flinchYawCap * mag, -IK_CONFIG.flinchYawCap, IK_CONFIG.flinchYawCap);
      st.flinchRoll = clampNum(st.flinchRoll - side * IK_CONFIG.flinchRollCap * mag, -IK_CONFIG.flinchRollCap, IK_CONFIG.flinchRollCap);
    }

    // 相容 37_main_bootstrap 的呼叫介面
    triggerEnemyHitFlinch(soldierId, dirSign) {
      this.triggerHitFlinch(soldierId, 0.72, typeof dirSign === 'number' ? dirSign : 0.0);
    }

    _classifyLocomotion(soldier, ctx) {
      const vel = ctx.moveVelocity || ctx.velocity || soldier.velocity || null;
      const vx = vel && typeof vel.x === 'number' ? vel.x : 0.0;
      const vz = vel && typeof vel.z === 'number' ? vel.z : 0.0;
      const horizSpeed = Math.hypot(vx, vz);

      const explicitSpeed = typeof ctx.moveSpeed === 'number' && !Number.isNaN(ctx.moveSpeed)
        ? Math.max(0.0, ctx.moveSpeed)
        : (typeof soldier.moveSpeed === 'number' && !Number.isNaN(soldier.moveSpeed) ? Math.max(0.0, soldier.moveSpeed) : 0.0);
      const speed = horizSpeed > 0.05 ? horizSpeed : explicitSpeed;

      const isCrouching = Boolean(ctx.isCrouching || soldier.isCrouching);
      const isSliding = Boolean(ctx.isSliding || soldier.isSliding);

      const rootYaw = soldier.rootGroup
        && soldier.rootGroup.rotation
        && typeof soldier.rootGroup.rotation.y === 'number'
        ? soldier.rootGroup.rotation.y
        : (typeof soldier.yaw === 'number' ? soldier.yaw : 0.0);

      let forwardSpeed = 0.0;
      let rightSpeed = 0.0;

      if (typeof ctx.forwardSpeed === 'number' && typeof ctx.rightSpeed === 'number'
        && (Math.abs(ctx.forwardSpeed) > 0.02 || Math.abs(ctx.rightSpeed) > 0.02)) {
        forwardSpeed = ctx.forwardSpeed;
        rightSpeed = ctx.rightSpeed;
      } else if (horizSpeed > 0.05) {
        const fwdX = -Math.sin(rootYaw);
        const fwdZ = -Math.cos(rootYaw);
        const rightX = Math.cos(rootYaw);
        const rightZ = -Math.sin(rootYaw);
        forwardSpeed = vx * fwdX + vz * fwdZ;
        rightSpeed = vx * rightX + vz * rightZ;
      } else if (typeof soldier.rightSpeed === 'number' && Math.abs(soldier.rightSpeed) > 0.05) {
        rightSpeed = soldier.rightSpeed;
      } else if (speed > 0.08) {
        forwardSpeed = speed;
      }

      const isMoving = speed > 0.08 || isSliding;
      const absRight = Math.abs(rightSpeed);
      const absForward = Math.abs(forwardSpeed);

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.12;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      // 橫向移動時嚴格鎖死為純橫移：直接滿權重 1.0 且清除前進速度分量，絕不混入前進步態
      let crabWeight = 0.0;
      if (isCrab) {
        crabWeight = 1.0;
        forwardSpeed = 0.0;
      }

      const isForward = isMoving && !isCrab;
      const isBackward = false;

      return {
        vx: vx,
        vz: vz,
        speed: isCrab ? absRight : speed,
        forwardSpeed: forwardSpeed,
        rightSpeed: rightSpeed,
        isMoving: isMoving,
        isForward: isForward,
        isBackward: isBackward,
        isCrab: isCrab,
        crabWeight: crabWeight,
        isCrouching: isCrouching,
        isSliding: isSliding
      };
    }

    _stepInertia(st, dt) {
      const safeDt = Math.max(0.006, dt);
      const flinchExp = Math.exp(-IK_CONFIG.flinchDecay * safeDt);
      const kickExp = Math.exp(-IK_CONFIG.fireKickDecay * safeDt);
      st.flinchPitch *= flinchExp;
      st.flinchYaw *= flinchExp;
      st.flinchRoll *= flinchExp;
      st.fireKick *= kickExp;
    }

    _stepPelvisAndLegs(THREE, soldier, st, dt, loc) {
      const blendAlpha = expAlpha(16.0, dt);
      const fastAlpha = expAlpha(30.0, dt);
      const crabBlendAlpha = expAlpha(32.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, fastAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, crabBlendAlpha);

      // 橫向加速度追蹤（驅動啟停與變向時的重心側壓）
      const rawLateralAccel = clampNum((loc.rightSpeed - st.prevRightSpeed) / Math.max(0.008, dt), -16.0, 16.0);
      st.smoothedLateralAccel = lerpNum(st.smoothedLateralAccel, rawLateralAccel, expAlpha(14.0, dt));
      st.prevRightSpeed = loc.rightSpeed;

      // 方向切換防抖：初次進入或明確變向時立即從「後腳拍齊」起手
      st.crabDirCooldown = Math.max(0.0, st.crabDirCooldown - dt);
      const absRightSpeed = Math.abs(loc.rightSpeed);
      if (absRightSpeed > 0.12) {
        const newDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
        const enteringCrab = loc.isCrab && !st.wasCrabbing && st.crabBlend < 0.35;
        const confirmedFlip = newDir !== st.crabDir
          && absRightSpeed >= IK_CONFIG.crabDirSwitchSpeedThreshold
          && st.crabDirCooldown <= 0.0;

        if (enteringCrab || confirmedFlip) {
          st.crabDir = newDir;
          st.crabPhase = 0.0;
          st.crabCycleIndex = 0;
          st.crabDirCooldown = IK_CONFIG.crabDirSwitchCooldownSec;
          const freshVar = createHumanCrabStepVariation();
          st.crabStepVarTarget = freshVar;
          if (enteringCrab) {
            st.crabStepVar = Object.assign({}, freshVar);
          }
        }
      }
      st.wasCrabbing = loc.isCrab;

      st.idleBreathPhase += dt * 1.4;
      const idleWave = Math.sin(st.idleBreathPhase) * (1.0 - 0.7 * st.moveBlend);

      // 橫移期間凍結前進相位，徹底杜絕任何前進步態滲入
      if (!loc.isCrab) {
        st.phase += computeCompactStepDelta(st, dt, loc);
      }
      if (st.crabBlend > 0.01 && loc.isMoving) {
        st.crabPhase += computeGroundedCrabPhaseDelta(st, dt, loc);
        const newCycleIdx = Math.floor(st.crabPhase / (Math.PI * 2.0));
        if (newCycleIdx !== st.crabCycleIndex) {
          st.crabCycleIndex = newCycleIdx;
          st.crabStepVarTarget = createHumanCrabStepVariation();
        }
      }

      const varAlpha = expAlpha(7.5, dt);
      st.crabStepVar.closeGapDeg = lerpNum(st.crabStepVar.closeGapDeg, st.crabStepVarTarget.closeGapDeg, varAlpha);
      st.crabStepVar.strideScale = lerpNum(st.crabStepVar.strideScale, st.crabStepVarTarget.strideScale, varAlpha);
      st.crabStepVar.liftScale = lerpNum(st.crabStepVar.liftScale, st.crabStepVarTarget.liftScale, varAlpha);
      st.crabStepVar.tempoScale = lerpNum(st.crabStepVar.tempoScale, st.crabStepVarTarget.tempoScale, varAlpha);
      st.crabStepVar.holdOffset = lerpNum(st.crabStepVar.holdOffset, st.crabStepVarTarget.holdOffset, varAlpha);

      const leftGait = sampleGaitCycle(st.phase);
      const rightGait = sampleGaitCycle(st.phase + Math.PI);

      const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
      const runBounce = Math.abs(Math.sin(st.phase));
      let pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
      let pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend * (1.0 - st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend * (1.0 - st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

      // 高剛性腿部追蹤：橫移時完整還原每次提膝、併腳定點與大步外跨，不被阻尼吞掉幅度
      const legAlpha = expAlpha(lerpNum(24.0, 56.0, st.crabBlend), dt);

      const baseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;

      const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      // 執行純橫向 Gather-First 戰術併步解算
      const lateralSpeedScale = clampNum(0.88 + Math.abs(loc.rightSpeed) * 0.16, 0.88, 1.24);
      const crabCycle = st.crabBlend > 0.005
        ? computeGatherFirstCrabCycle(
            st.crabPhase,
            st.crabDir,
            lateralSpeedScale,
            st.crouchBlend,
            st.smoothedLateralAccel,
            baseThigh,
            baseKnee,
            st.crabStepVar
          )
        : null;

      if (crabCycle && st.crabBlend > 0.005) {
        pelvisSwayX = lerpNum(pelvisSwayX, crabCycle.pelvisSwayX, st.crabBlend);
        pelvisBobY = lerpNum(pelvisBobY, crabCycle.pelvisBobY, st.crabBlend);
        pelvisRoll = lerpNum(pelvisRoll, crabCycle.pelvisRollZ, st.crabBlend);
        pelvisPushZ = lerpNum(pelvisPushZ, crabCycle.pelvisPushZ, st.crabBlend);
      }

      const applySegmentedLeg = (legPivot, sidePrefix, gait, sideSign, crabLeg) => {
        if (!legPivot) return;
        const seg = ensureSegmentedLegRig(soldier, sidePrefix);

        const stanceDrive = gait.isStance ? (gait.toePush * 0.92 + gait.footRoll * 0.08) : 0.0;
        const swingLift = !gait.isStance ? gait.swingArc : 0.0;

        let thighRotX = baseThigh
          - stanceDrive * IK_CONFIG.thighPushBackRad * st.moveBlend * st.forwardBlend
          + swingLift * IK_CONFIG.thighSwingAmpRad * st.moveBlend * st.forwardBlend;

        let shinRotX = baseKnee
          + stanceDrive * IK_CONFIG.kneePushExtendRad * 0.85 * st.moveBlend * st.forwardBlend
          + swingLift * IK_CONFIG.kneeSwingAddRad * st.moveBlend * st.forwardBlend;

        let spreadRollZ = sideSign * IK_CONFIG.legSpreadHalfAngleRad;
        let outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

        if (st.crabBlend > 0.005 && crabLeg) {
          spreadRollZ = lerpNum(spreadRollZ, crabLeg.targetRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabLeg.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabLeg.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, outwardTwistY + crabLeg.hipTwistDeltaY, st.crabBlend);
        }

        // 中線防交叉保險鎖（不干擾 <10° 拍齊）
        const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
        if (st.crabBlend > 0.15) {
          if (sideSign > 0.0) spreadRollZ = Math.max(minClear, spreadRollZ);
          else spreadRollZ = Math.min(-minClear, spreadRollZ);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.78, 0.78), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.55, 1.95), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.62, 0.62), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.30, 0.12), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.30, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, -1.0, crabCycle ? crabCycle.left : null);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, 1.0, crabCycle ? crabCycle.right : null);

      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.085;
      const baseCrabYaw = st.crabBlend > 0.005
        ? clampNum(-loc.rightSpeed * 0.085, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;
      const dynamicStepYaw = (crabCycle && st.crabBlend > 0.005)
        ? crabCycle.pelvisYawDelta * (hasUpperPivot ? 1.0 : 0.30) * st.crabBlend
        : 0.0;

      const crabRollDamp = hasUpperPivot ? 1.0 : lerpNum(1.0, 0.38, st.crabBlend);
      const finalPelvisYaw = pelvisYaw + baseCrabYaw + dynamicStepYaw;
      const finalPelvisRoll = pelvisRoll * crabRollDamp + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.42, 0.05);
        const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad * st.crabBlend
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        const bodyPosAlpha = expAlpha(lerpNum(18.0, 38.0, st.crabBlend), dt);
        const bodyRotAlpha = expAlpha(lerpNum(15.0, 30.0, st.crabBlend), dt);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, bodyPosAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, bodyPosAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, bodyPosAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.52, 0.22), bodyRotAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, bodyRotAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, bodyRotAlpha);
      }
    }

    /**
     * 上下半身解耦（Upper-Lower Dissociation）：
     * 下盤大幅度俐落併步與外跨時，上半身強反向鎖穩瞄準線與水平肩線。
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      if (!upperPivot) return;

      const upperAlpha = expAlpha(32.0, dt);
      const hasTarget = ctx && ctx.hasTarget !== false;
      const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.55;

      const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
      const counterRoll = -st.appliedPelvisRoll * 0.90 + st.flinchRoll * 0.45;
      const recoilPitch = st.fireKick + st.flinchPitch * 0.65;

      upperPivot.rotation.x = lerpNum(upperPivot.rotation.x, clampNum(recoilPitch, -0.25, 0.30), upperAlpha);
      upperPivot.rotation.y = lerpNum(upperPivot.rotation.y, clampNum(counterYaw, -0.45, 0.45), upperAlpha);
      upperPivot.rotation.z = lerpNum(upperPivot.rotation.z, clampNum(counterRoll, -0.25, 0.25), upperAlpha);
    }

    updateSoldier(soldier, deltaTime, ikContext) {
      const THREE = global.THREE;
      if (!THREE || !soldier || !soldier.alive || !soldier.rootGroup) return;

      const dt = clampNum(typeof deltaTime === 'number' ? deltaTime : 0.016, 0.0001, 0.1);
      const ctx = ikContext || {};
      const st = this._getState(soldier.id);

      const loc = this._classifyLocomotion(soldier, ctx);
      this._stepInertia(st, dt);
      this._stepPelvisAndLegs(THREE, soldier, st, dt, loc);
      this._stepUpperBody(soldier, st, dt, ctx);
    }

    updateBatch(deltaTime, contexts) {
      if (!this.soldierManager || typeof this.soldierManager.getAllSoldiers !== 'function') return;
      const soldiers = this.soldierManager.getAllSoldiers();
      if (!Array.isArray(soldiers)) return;

      const isMap = contexts && typeof contexts.get === 'function';
      const isArr = Array.isArray(contexts);

      for (let i = 0; i < soldiers.length; i = i + 1) {
        const s = soldiers[i];
        if (!s || !s.alive) continue;

        let ctx = null;
        if (isMap) ctx = contexts.get(s.id) || null;
        else if (isArr) ctx = contexts.find((x) => x && (x.id === s.id || x.soldierId === s.id)) || null;

        this.updateSoldier(s, deltaTime, ctx);
      }
    }

    dispose() {
      for (let i = 0; i < this._unsubs.length; i++) {
        if (typeof this._unsubs[i] === 'function') this._unsubs[i]();
      }
      this._unsubs = [];
      this._states.clear();
      this.initialized = false;
    }
  }

  const ikInstance = new EnemyUpperLowerIKSystem();
  const moduleExport = {
    EnemyUpperLowerIKClass: EnemyUpperLowerIKSystem,
    instance: ikInstance,
    UPPER_LOWER_IK_CONFIG: IK_CONFIG
  };

  TacticalWarfare.EnemyUpperLowerIK = ikInstance;
  TacticalWarfare.registerModule('27_enemy_upper_lower_ik', moduleExport);
})(window);

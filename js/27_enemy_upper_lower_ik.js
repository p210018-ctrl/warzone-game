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
    // Gather-First 戰術併步（後腳先拍齊前腳 <10° -> 站穩交接 -> 前腳再外跨）
    // =========================================================================
    crabMinLateralSpeed: 0.22,
    crabLateralToForwardRatio: 0.42,
    crabForwardSwingScale: 0.28,

    // 距離驅動步距與溫和節奏：確保肉眼清楚看見「併腳 -> 站穩 -> 外跨」，不抽搐
    crabStrideMetersMin: 0.95,
    crabStrideMetersMax: 1.65,
    crabMinPhaseRate: 2.60,
    crabMaxPhaseRate: 9.60,

    // 併步夾角與鎖地掃角控制（兩腳拍齊時夾角嚴格 < 10° 並含真人微誤差）
    crabMinMidlineClearanceRad: 0.8 * DEG2RAD,   // 單腳中線防交叉下限（保留 <10° 拍齊空間）
    crabMinInterLegAngleRad: 4.6 * DEG2RAD,      // 雙腳最小安全夾角（防穿模）
    crabCloseGapMinDeg: 5.4,                     // 併步拍齊時最小夾角（度）
    crabCloseGapMaxDeg: 8.9,                     // 併步拍齊時最大夾角（度，嚴格 < 10°）
    crabLeadLiftMinRollRad: 1.2 * DEG2RAD,       // 前腳離地外跨時的最小外偏角
    crabStanceSweepRateRad: 15.0 * DEG2RAD,      // 支撐腳貼地每週期掃過的標準角度

    // 方向切換防抖（避免橫速在 0 附近微震導致反覆重置相位而抽搐）
    crabDirSwitchSpeedThreshold: 0.26,
    crabDirSwitchCooldownSec: 0.14,

    // Phase 1 & 2：跟隨腳（後腳）低姿俐落內收拍齊、踩實吸震、穩健支撐
    crabTrailGatherThighRad: 0.20,               // 後腳併步時適度抬腿（貼地俐落不誇張）
    crabTrailGatherKneeRad: -0.32,               // 後腳併步時自然微屈膝
    crabTrailPlantThighRad: 0.06,                // 後腳拍齊踩實瞬間微屈髖吃重
    crabTrailPlantKneeRad: -0.10,                // 後腳拍齊踩實瞬間吸震頓點
    crabTrailPushThighRad: -0.08,                // 前腳外跨期間，後腳釘地穩撐微蹬
    crabTrailPushKneeRad: 0.12,                  // 後腳穩撐推進時的微蹬展

    // Phase 3 & 4：領先腳（前腳）待後腳站穩後再外跨、落地踩實
    crabLeadStepOutThighRad: 0.21,               // 前腳外跨時適度抬腿
    crabLeadStepOutKneeRad: -0.30,               // 前腳外跨時自然折膝
    crabLeadPlantThighRad: 0.07,                 // 前腳外跨落地微屈髖吸震
    crabLeadPlantKneeRad: -0.11,                 // 前腳外跨落地微屈膝吃重
    crabLeadStanceDriveKneeRad: 0.04,            // 前腳支撐等後腳拍齊時的穩定撐力

    // 微幅前後錯步、低重心控制與上身水平鎖穩
    crabSagittalStaggerRad: 0.07,                // 克制的前後錯步，保留立體感不亂甩
    crabHipTurnYRad: 0.10,                       // 膝與足部略順移動方向微旋
    crabPelvisYawMaxRad: 0.14,                   // 下盤扭轉上限
    crabPelvisStepYawAmp: 0.028,                 // 併步與外跨時的克制發力扭轉
    crabUpperCounterYawRatio: 0.96,              // 上半身鎖穩瞄準線

    // 重心下壓與平穩橫移
    crabBaseStanceDropY: -0.052,                 // 戰術低重心基礎壓低
    crabGeoSpanDropAmp: 0.028,                   // 兩腳張開時的幾何下沉補償
    crabPelvisPlantDropAmp: 0.016,               // 踩地瞬間紮實重量頓點
    crabTransferDipAmp: 0.014,                   // Phase 2 拍齊交接時的重心微沉
    crabPelvisSwayAmp: 0.046,                    // 重心明確於兩支撐腳間轉移
    crabPelvisRollAmp: 0.024,                    // 克制的骨盆側傾
    crabAccelBankAmp: 0.026,                     // 啟停變向時的輕微慣性側壓
    crabPelvisLeanExtraRad: -4.2 * DEG2RAD,      // 橫移時略微前傾壓槍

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

  function smootherstep01(edge0, edge1, x) {
    const span = edge1 - edge0;
    if (Math.abs(span) < 1e-6) return x >= edge1 ? 1.0 : 0.0;
    const n = clampNum((x - edge0) / span, 0.0, 1.0);
    return n * n * n * (n * (n * 6.0 - 15.0) + 10.0);
  }

  /**
   * 產生單一步態週期的真人微誤差：
   * 每踏完完整一輪才抽一次新目標並平滑過渡，模擬真人落點不完全一致且絕不逐幀抖動。
   */
  function createHumanCrabStepVariation() {
    return {
      closeGapDeg: randRange(IK_CONFIG.crabCloseGapMinDeg, IK_CONFIG.crabCloseGapMaxDeg),
      strideScale: randRange(0.92, 1.08),
      liftScale: randRange(0.88, 1.12),
      tempoScale: randRange(0.94, 1.06),
      holdOffset: randRange(-0.015, 0.015),
      staggerOffset: randRange(-0.022, 0.022)
    };
  }

  function computeCompactStepDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving || st.moveBlend <= 0.01) {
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
   * 距離驅動橫移相位推進器：
   * 控制併步週期落在 0.65s ~ 1.4s 區間，讓「拍齊 -> 站穩 -> 外跨」節奏清晰不抽搐。
   */
  function computeGroundedCrabPhaseDelta(st, dt, loc) {
    if (!st || !loc || !loc.isMoving) {
      return 0.0;
    }

    const absLat = Math.abs(loc.rightSpeed);
    const absFwd = Math.abs(loc.forwardSpeed);
    const effectiveSpeed = Math.hypot(absLat, absFwd * 0.30);
    if (effectiveSpeed < 0.06) {
      return 0.0;
    }

    const speedT = clampNum((effectiveSpeed - 0.45) / 2.65, 0.0, 1.0);
    const strideMeters = lerpNum(IK_CONFIG.crabStrideMetersMin, IK_CONFIG.crabStrideMetersMax, speedT)
      * (1.0 - 0.14 * st.crouchBlend);

    const tempoScale = st.crabStepVar ? st.crabStepVar.tempoScale : 1.0;
    const rawRate = (effectiveSpeed / Math.max(0.75, strideMeters)) * Math.PI * 2.0 * tempoScale;
    const clampedRate = clampNum(rawRate, IK_CONFIG.crabMinPhaseRate, IK_CONFIG.crabMaxPhaseRate);
    return clampedRate * dt;
  }

  /**
   * Gather-First 真人併步（以向右移 dir = +1 為例，左移 dir = -1 完整鏡像）：
   *
   * 1. Phase 1 — 左腳先拍向右腳 [0.00, 0.36)：
   *    - 右腳（領先腳）：穩穩踩地承重，隨身體右移以固定地速線性後退。
   *    - 左腳（跟隨腳）：平順微抬，向內收攏拍向右腳，落地時雙腳夾角精準收至 < 10°（約 5.4°~8.9° 真人微誤差）。
   * 2. Phase 2 — 左腳拍齊站穩與重心交接 [0.36, 0.56 ± 0.015)：
   *    - 雙腳皆踩實地面且以完全相同角速度鎖地平行移動，整個停頓期雙腳夾角維持 < 10° 不分開。
   *    - 重心從右腳明確移交至左腳，右腳此時尚未跨出。
   * 3. Phase 3 — 右腳再向右側外跨 [0.56, 0.86)：
   *    - 確認左腳站穩承重後，右腳才卸重微抬並向外側跨出拉開站距。
   *    - 左腳釘地穩健支撐並平順送出重心。
   * 4. Phase 4 — 右腳落地站穩 [0.86, 1.00)：
   *    - 右腳踩實吸震並接回重心，無縫銜接下一輪「左腳拍向右腳」。
   */
  function computeGatherFirstCrabCycle(
    crabPhase,
    rightDir,
    forwardSpeed,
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
      closeGapDeg: 7.0,
      strideScale: 1.0,
      liftScale: 1.0,
      tempoScale: 1.0,
      holdOffset: 0.0,
      staggerOffset: 0.0
    };

    const amp = clampNum(speedScale, 0.66, 1.15) * (1.0 - 0.14 * crouchBlend);
    const fwdBias = clampNum(forwardSpeed * 0.10, -0.18, 0.18) * IK_CONFIG.crabForwardSwingScale;
    const staggerBase = Math.max(0.02, IK_CONFIG.crabSagittalStaggerRad + sv.staggerOffset);

    const GATHER_END = 0.36;
    const HOLD_END = clampNum(0.56 + sv.holdOffset, 0.535, 0.585);
    const STEPOUT_END = 0.86;

    const holdDur = HOLD_END - GATHER_END;
    const leadStanceDur = (1.0 - STEPOUT_END) + HOLD_END;
    const trailStanceDur = 1.0 - GATHER_END;

    // -------------------------------------------------------------------------
    // 計算雙腳鎖地角速度與拍齊目標角：
    // 確保 Phase 2 整個停頓期間，兩腳夾角 (leadDirRoll - trailDirRoll) === closeGapRad (< 10°)
    // -------------------------------------------------------------------------
    const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
    const closeGapRad = clampNum(sv.closeGapDeg, 5.2, 9.2) * DEG2RAD;
    const rawSweepRate = IK_CONFIG.crabStanceSweepRateRad * amp * sv.strideScale;
    const desiredHoldDrift = rawSweepRate * holdDur;

    const maxLeadAtGather = Math.max(minClear + 1.2 * DEG2RAD, closeGapRad - minClear);
    const desiredLeadAtGather = IK_CONFIG.crabLeadLiftMinRollRad + desiredHoldDrift;
    const leadAtGather = clampNum(
      desiredLeadAtGather,
      Math.min(maxLeadAtGather, IK_CONFIG.crabLeadLiftMinRollRad + 1.2 * DEG2RAD),
      maxLeadAtGather
    );
    const leadStepStart = Math.max(minClear, leadAtGather - desiredHoldDrift);
    const effectiveRate = Math.max(
      4.0 * DEG2RAD,
      (leadAtGather - leadStepStart) / Math.max(0.08, holdDur)
    );

    const leadLand = leadStepStart + effectiveRate * leadStanceDur;
    const trailAtGather = leadAtGather - closeGapRad;
    const trailOuter = trailAtGather - effectiveRate * trailStanceDur;

    // -------------------------------------------------------------------------
    // 1. 跟隨腳（Trailing Leg，位於 -dir 側）：先拍向領先腳 -> 站穩交接 -> 釘地支撐
    // -------------------------------------------------------------------------
    let trailDirRoll = trailAtGather;
    let trailLift = 0.0;
    let trailPlantImpact = 0.0;
    let trailPushActive = 0.0;
    let trailThighDelta = 0.0;
    let trailShinDelta = 0.0;
    let trailHipTwistExtra = 0.0;

    if (u < GATHER_END) {
      // Phase 1：跟隨腳平順離地，俐落拍向領先腳（sin^2 曲線確保起落零抖動）
      const swT = u / GATHER_END;
      const gatherT = smootherstep01(0.0, 1.0, swT);
      trailDirRoll = lerpNum(trailOuter, trailAtGather, gatherT);

      const sinSw = Math.sin(swT * Math.PI);
      trailLift = sinSw * sinSw * sv.liftScale;

      // 銜接上一輪末段微撐的平順釋放，確保跨 u=0/1 零跳變
      const pushRelease = 1.0 - smoothstep01(0.0, 0.24, swT);
      trailPushActive = pushRelease;

      const staggerGather = lerpNum(0.85, 0.22, gatherT);

      trailThighDelta = IK_CONFIG.crabTrailGatherThighRad * trailLift * amp
        + IK_CONFIG.crabTrailPushThighRad * pushRelease * amp
        - staggerBase * staggerGather * amp
        - fwdBias * lerpNum(0.75, 0.20, gatherT);

      trailShinDelta = IK_CONFIG.crabTrailGatherKneeRad * trailLift * amp
        + IK_CONFIG.crabTrailPushKneeRad * pushRelease * amp;

      trailHipTwistExtra = dir * lerpNum(0.04, 0.0, gatherT) * amp;
    } else {
      // Phase 2、3、4：跟隨腳於領先腳旁踩實站穩，並全程等速鎖地支撐直到下輪起腳
      const trailStanceU = u - GATHER_END;
      const stT = clampNum(trailStanceU / trailStanceDur, 0.0, 1.0);
      trailDirRoll = trailAtGather - effectiveRate * trailStanceU;

      // Phase 2 拍齊踩實吸震（對應 u in [0.36, ~0.52)）
      const plantEndT = clampNum((holdDur * 0.85) / trailStanceDur, 0.14, 0.30);
      if (stT < plantEndT) {
        const pSin = Math.sin((stT / plantEndT) * Math.PI);
        trailPlantImpact = pSin * pSin;
      }

      // Phase 3 前腳外跨期間，後腳穩健釘地支撐推進
      const pushStartT = clampNum((holdDur * 0.80) / trailStanceDur, 0.18, 0.34);
      trailPushActive = smoothstep01(pushStartT, 0.92, stT);
      const staggerStance = lerpNum(0.22, 0.85, stT);

      trailThighDelta = IK_CONFIG.crabTrailPlantThighRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushThighRad * trailPushActive * amp
        - staggerBase * staggerStance * amp
        - fwdBias * lerpNum(0.20, 0.75, stT);

      trailShinDelta = IK_CONFIG.crabTrailPlantKneeRad * trailPlantImpact * amp
        + IK_CONFIG.crabTrailPushKneeRad * trailPushActive * amp;

      trailHipTwistExtra = dir * 0.04 * trailPushActive * amp;
    }

    // -------------------------------------------------------------------------
    // 2. 領先腳（Leading Leg，位於 +dir 側）：釘地等後腳拍齊 -> 確認站穩後外跨 -> 落地踩實
    // -------------------------------------------------------------------------
    let leadDirRoll = leadLand;
    let leadLift = 0.0;
    let leadPlantImpact = 0.0;
    let leadThighDelta = 0.0;
    let leadShinDelta = 0.0;
    let leadHipTwistExtra = 0.0;

    if (u >= HOLD_END && u < STEPOUT_END) {
      // Phase 3：跟隨腳已拍齊站穩接管體重，領先腳平順抬腿向外側跨出
      const swT = (u - HOLD_END) / (STEPOUT_END - HOLD_END);
      const reachT = smootherstep01(0.0, 1.0, swT);
      leadDirRoll = lerpNum(leadStepStart, leadLand, reachT);

      const sinSw = Math.sin(swT * Math.PI);
      leadLift = sinSw * sinSw * sv.liftScale;

      const reachSnap = smoothstep01(0.55, 0.84, swT) * (1.0 - smoothstep01(0.84, 1.0, swT));
      const staggerSwing = lerpNum(0.25, 0.85, reachT);

      leadThighDelta = IK_CONFIG.crabLeadStepOutThighRad * leadLift * amp
        + staggerBase * staggerSwing * amp
        + fwdBias * lerpNum(-0.20, 0.75, reachT);

      leadShinDelta = IK_CONFIG.crabLeadStepOutKneeRad * leadLift * amp
        + 0.05 * reachSnap * amp;

      leadHipTwistExtra = -dir * 0.06 * reachT * amp;
    } else {
      // Phase 4 落地踩實 [0.86, 1.00) + Phase 1 & 2 支撐等併步 [0.00, HOLD_END)：全程等速鎖地
      const leadStanceU = u >= STEPOUT_END ? (u - STEPOUT_END) : (u + (1.0 - STEPOUT_END));
      const stT = clampNum(leadStanceU / leadStanceDur, 0.0, 1.0);
      leadDirRoll = leadLand - effectiveRate * leadStanceU;

      // 外跨落地吸震（前 24% 支撐期，自然橫跨 u=0/1 邊界）
      if (stT < 0.24) {
        const lSin = Math.sin((stT / 0.24) * Math.PI);
        leadPlantImpact = lSin * lSin;
      }

      const supportArc = Math.sin(smoothstep01(0.20, 0.96, stT) * Math.PI);
      const staggerStance = lerpNum(0.85, 0.25, stT);

      leadThighDelta = IK_CONFIG.crabLeadPlantThighRad * leadPlantImpact * amp
        - 0.03 * supportArc * amp
        + staggerBase * staggerStance * amp
        + fwdBias * lerpNum(0.75, -0.20, stT);

      leadShinDelta = IK_CONFIG.crabLeadPlantKneeRad * leadPlantImpact * amp
        + IK_CONFIG.crabLeadStanceDriveKneeRad * supportArc * amp;

      leadHipTwistExtra = -dir * lerpNum(0.06, 0.0, stT) * amp;
    }

    // -------------------------------------------------------------------------
    // 3. 轉換為左右腿骨骼目標值 + 最小防穿模保護（保留 <10° 拍齊空間）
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

    // 右移（dir > 0）：右腳=領先、左腳=跟隨（左先拍右 -> 右再外跨）
    // 左移（dir < 0）：左腳=領先、右腳=跟隨（右先拍左 -> 左再外跨）
    const leftLeg = dir > 0.0 ? trailMotion : leadMotion;
    const rightLeg = dir > 0.0 ? leadMotion : trailMotion;

    leftLeg.targetRollZ = Math.min(-minClear, leftLeg.targetRollZ);
    rightLeg.targetRollZ = Math.max(minClear, rightLeg.targetRollZ);

    // 雙腳最小安全夾角保護（防穿模同時絕不干擾 5.2°~9.2° 拍齊範圍）
    const minInterAngle = IK_CONFIG.crabMinInterLegAngleRad;
    const currentInterAngle = rightLeg.targetRollZ - leftLeg.targetRollZ;
    if (currentInterAngle < minInterAngle) {
      const pad = (minInterAngle - currentInterAngle) * 0.5;
      leftLeg.targetRollZ -= pad;
      rightLeg.targetRollZ += pad;
    }

    // -------------------------------------------------------------------------
    // 4. 骨盆重心轉移、低姿平穩控制與拍齊頓點（上身平穩不晃動）
    // -------------------------------------------------------------------------
    const legSpan = Math.abs(rightLeg.targetRollZ - leftLeg.targetRollZ);
    const geoSpanDrop = -IK_CONFIG.crabGeoSpanDropAmp * smoothstep01(0.14, 0.55, legSpan);

    const impactDrop = -IK_CONFIG.crabPelvisPlantDropAmp * (leadPlantImpact * 0.85 + trailPlantImpact) * amp;
    const transferDip = -IK_CONFIG.crabTransferDipAmp * trailPlantImpact * amp;
    const pelvisBobY = IK_CONFIG.crabBaseStanceDropY + geoSpanDrop + impactDrop + transferDip;

    // 明確重心歸屬：
    // Phase 1 後腳內收 -> 重心穩壓領先腳 (+1.0)
    // Phase 2 雙腳拍齊停頓 -> 重心明確移交至跟隨腳 (+1.0 -> -0.78)
    // Phase 3 前腳外跨 -> 重心穩壓跟隨腳 (-0.78)
    // Phase 4 前腳踩實 -> 重心平順交回領先腳 (-0.78 -> +1.0)
    let weightOnLead = 1.0;
    const transferStart = GATHER_END - 0.02;
    const transferEnd = HOLD_END - 0.02;
    const returnStart = STEPOUT_END - 0.02;
    const returnEnd = 0.04;
    const returnDur = (1.0 - returnStart) + returnEnd;

    if (u >= returnEnd && u < transferStart) {
      weightOnLead = 1.0;
    } else if (u >= transferStart && u < transferEnd) {
      weightOnLead = lerpNum(1.0, -0.78, smootherstep01(transferStart, transferEnd, u));
    } else if (u >= transferEnd && u < returnStart) {
      weightOnLead = -0.78;
    } else {
      const wrapU = u >= returnStart ? (u - returnStart) : (u + (1.0 - returnStart));
      weightOnLead = lerpNum(-0.78, 1.0, smootherstep01(0.0, returnDur, wrapU));
    }
    const pelvisSwayX = dir * IK_CONFIG.crabPelvisSwayAmp * weightOnLead * amp;

    const accelBank = clampNum(-lateralAccel * 0.007, -IK_CONFIG.crabAccelBankAmp, IK_CONFIG.crabAccelBankAmp);
    const gaitRoll = -dir * IK_CONFIG.crabPelvisRollAmp
      * (trailPushActive * 0.50 - leadPlantImpact * 0.55 + trailPlantImpact * 0.40)
      * amp;
    const pelvisRollZ = gaitRoll + accelBank;

    const pelvisYawDelta = -dir * IK_CONFIG.crabPelvisStepYawAmp
      * (trailPushActive * 0.55 - trailLift * 0.30 - leadPlantImpact * 0.30)
      * amp;

    const pelvisPushZ = -0.010 * (trailPushActive * 0.5 + trailPlantImpact * 0.5 + leadPlantImpact * 0.4) * amp;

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

    // 相容 37_main_bootstrap_3.js 的呼叫介面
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

      const explicitStrafe = Boolean(ctx.isStrafing || soldier.isStrafing || ctx.isCrab) && absRight >= 0.14;
      const hasEnoughLateral = absRight >= IK_CONFIG.crabMinLateralSpeed;
      const lateralRatioOk = absForward < 1e-4
        ? hasEnoughLateral
        : absRight >= absForward * IK_CONFIG.crabLateralToForwardRatio;

      const isCrab = isMoving && (explicitStrafe || (hasEnoughLateral && lateralRatioOk));

      let crabWeight = 0.0;
      if (isMoving) {
        if (explicitStrafe) {
          crabWeight = clampNum(absRight / Math.max(absRight + absForward * 0.42, 0.22), 0.68, 1.0);
        } else if (hasEnoughLateral && lateralRatioOk) {
          const ratio = absRight / Math.max(absRight + absForward, 0.001);
          crabWeight = smoothstep01(0.28, 0.70, ratio);
        }
      }

      const isForward = isMoving && !isCrab;
      const isBackward = false;

      return {
        vx: vx,
        vz: vz,
        speed: speed,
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
      const blendAlpha = expAlpha(14.0, dt);
      const fastAlpha = expAlpha(22.0, dt);
      const crabBlendAlpha = expAlpha(16.0, dt);

      st.moveBlend = lerpNum(st.moveBlend, loc.isMoving ? 1.0 : 0.0, blendAlpha);
      st.crouchBlend = lerpNum(st.crouchBlend, loc.isCrouching ? 1.0 : 0.0, blendAlpha);
      st.slideBlend = lerpNum(st.slideBlend, loc.isSliding ? 1.0 : 0.0, fastAlpha);
      st.forwardBlend = lerpNum(st.forwardBlend, loc.isForward ? 1.0 : 0.0, blendAlpha);
      st.backwardBlend = lerpNum(st.backwardBlend, loc.isBackward ? 1.0 : 0.0, blendAlpha);
      st.crabBlend = lerpNum(st.crabBlend, loc.crabWeight, crabBlendAlpha);

      // 橫向加速度追蹤（驅動啟停與變向時的重心微側壓）
      const rawLateralAccel = clampNum((loc.rightSpeed - st.prevRightSpeed) / Math.max(0.008, dt), -14.0, 14.0);
      st.smoothedLateralAccel = lerpNum(st.smoothedLateralAccel, rawLateralAccel, expAlpha(11.0, dt));
      st.prevRightSpeed = loc.rightSpeed;

      // 方向切換防抖：避免橫速微震時反覆重置相位造成抽搐；初次進入或明確反轉則從「後腳先拍齊」乾淨起手
      st.crabDirCooldown = Math.max(0.0, st.crabDirCooldown - dt);
      const absRightSpeed = Math.abs(loc.rightSpeed);
      if (absRightSpeed > 0.14) {
        const newDir = loc.rightSpeed >= 0.0 ? 1.0 : -1.0;
        const enteringCrab = loc.isCrab && !st.wasCrabbing && st.crabBlend < 0.25;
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

      // 前進/常規相位與橫移併步相位獨立推進
      st.phase += computeCompactStepDelta(st, dt, loc);
      if (st.crabBlend > 0.01 && loc.isMoving) {
        st.crabPhase += computeGroundedCrabPhaseDelta(st, dt, loc);
        const newCycleIdx = Math.floor(st.crabPhase / (Math.PI * 2.0));
        if (newCycleIdx !== st.crabCycleIndex) {
          st.crabCycleIndex = newCycleIdx;
          st.crabStepVarTarget = createHumanCrabStepVariation();
        }
      }

      // 平滑逼近本輪真人微誤差，跨步零跳變
      const varAlpha = expAlpha(5.5, dt);
      st.crabStepVar.closeGapDeg = lerpNum(st.crabStepVar.closeGapDeg, st.crabStepVarTarget.closeGapDeg, varAlpha);
      st.crabStepVar.strideScale = lerpNum(st.crabStepVar.strideScale, st.crabStepVarTarget.strideScale, varAlpha);
      st.crabStepVar.liftScale = lerpNum(st.crabStepVar.liftScale, st.crabStepVarTarget.liftScale, varAlpha);
      st.crabStepVar.tempoScale = lerpNum(st.crabStepVar.tempoScale, st.crabStepVarTarget.tempoScale, varAlpha);
      st.crabStepVar.holdOffset = lerpNum(st.crabStepVar.holdOffset, st.crabStepVarTarget.holdOffset, varAlpha);
      st.crabStepVar.staggerOffset = lerpNum(st.crabStepVar.staggerOffset, st.crabStepVarTarget.staggerOffset, varAlpha);

      const leftGait = sampleGaitCycle(st.phase);
      const rightGait = sampleGaitCycle(st.phase + Math.PI);

      const lowStanceDrop = IK_CONFIG.baseLowPelvisY * (1.0 - 0.35 * st.crouchBlend);
      const crouchDrop = IK_CONFIG.crouchPelvisY * st.crouchBlend;
      const slideDrop = IK_CONFIG.slidePelvisY * st.slideBlend;

      const bobScale = (1.0 - 0.45 * st.crouchBlend) * (0.25 + 0.75 * st.moveBlend);
      const runBounce = Math.abs(Math.sin(st.phase));
      let pelvisBobY = runBounce * IK_CONFIG.pelvisBobAmp * bobScale;
      let pelvisSwayX = -Math.sin(st.phase) * IK_CONFIG.pelvisSwayXAmp * st.moveBlend;
      let pelvisPushZ = -runBounce * IK_CONFIG.pelvisPushZAmp * st.moveBlend * (1.0 - 0.75 * st.crabBlend);
      let pelvisYaw = -Math.sin(st.phase) * IK_CONFIG.pelvisYawAmp * st.moveBlend * (1.0 - 0.92 * st.crabBlend);
      let pelvisRoll = Math.cos(st.phase) * IK_CONFIG.pelvisRollAmp * st.moveBlend;

      // 適度平順的腿部追蹤阻尼：兼顧清晰落點與消除高頻抽動
      const legAlpha = expAlpha(lerpNum(22.0, 26.0, st.crabBlend), dt);

      const baseThigh = IK_CONFIG.thighBaseRad
        + IK_CONFIG.thighMoveBiasRad * st.moveBlend
        + IK_CONFIG.crouchHipDelta * st.crouchBlend;

      const baseKnee = IK_CONFIG.kneeAngleRad + IK_CONFIG.crouchKneeDelta * st.crouchBlend;

      // 執行 Gather-First 真人併步解算
      const lateralSpeedScale = clampNum(Math.abs(loc.rightSpeed) / 2.25, 0.66, 1.15);
      const crabCycle = st.crabBlend > 0.005
        ? computeGatherFirstCrabCycle(
            st.crabPhase,
            st.crabDir,
            loc.forwardSpeed,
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
          - stanceDrive * IK_CONFIG.thighPushBackRad * st.moveBlend
          + swingLift * IK_CONFIG.thighSwingAmpRad * st.moveBlend;

        let shinRotX = baseKnee
          + stanceDrive * IK_CONFIG.kneePushExtendRad * 0.85 * st.moveBlend
          + swingLift * IK_CONFIG.kneeSwingAddRad * st.moveBlend;

        let spreadRollZ = sideSign * IK_CONFIG.legSpreadHalfAngleRad;
        let outwardTwistY = -sideSign * IK_CONFIG.legTwistOutRad;

        if (st.crabBlend > 0.005 && crabLeg) {
          spreadRollZ = lerpNum(spreadRollZ, crabLeg.targetRollZ, st.crabBlend);
          thighRotX = lerpNum(thighRotX, crabLeg.thighRotX, st.crabBlend);
          shinRotX = lerpNum(shinRotX, crabLeg.shinRotX, st.crabBlend);
          outwardTwistY = lerpNum(outwardTwistY, outwardTwistY + crabLeg.hipTwistDeltaY, st.crabBlend);
        }

        // 中線防交叉保險鎖（單側 0.8°，不阻擋併步拍齊 < 10°）
        const minClear = IK_CONFIG.crabMinMidlineClearanceRad;
        if (st.crabBlend > 0.15) {
          if (sideSign > 0.0) spreadRollZ = Math.max(minClear, spreadRollZ);
          else spreadRollZ = Math.min(-minClear, spreadRollZ);
        }

        legPivot.rotation.x = lerpNum(legPivot.rotation.x, 0.0, legAlpha);
        legPivot.rotation.z = lerpNum(legPivot.rotation.z, clampNum(spreadRollZ, -0.70, 0.70), legAlpha);

        if (seg.thigh) {
          seg.thigh.rotation.x = lerpNum(seg.thigh.rotation.x, clampNum(thighRotX, -0.55, 1.85), legAlpha);
          seg.thigh.rotation.y = lerpNum(seg.thigh.rotation.y, clampNum(outwardTwistY, -0.58, 0.58), legAlpha);
        }
        if (seg.shin) {
          seg.shin.rotation.x = lerpNum(seg.shin.rotation.x, clampNum(shinRotX, -2.20, 0.08), legAlpha);
          seg.shin.rotation.y = lerpNum(seg.shin.rotation.y, outwardTwistY * 0.30, legAlpha);
        }
      };

      applySegmentedLeg(soldier.leftLegPivot, 'Left', leftGait, -1.0, crabCycle ? crabCycle.left : null);
      applySegmentedLeg(soldier.rightLegPivot, 'Right', rightGait, 1.0, crabCycle ? crabCycle.right : null);

      const hasUpperPivot = Boolean(resolveUpperBodyPivot(soldier));
      const maxPelvisYaw = hasUpperPivot ? IK_CONFIG.crabPelvisYawMaxRad : 0.075;
      const baseCrabYaw = st.crabBlend > 0.005
        ? clampNum(-loc.rightSpeed * 0.075, -maxPelvisYaw, maxPelvisYaw) * st.crabBlend
        : 0.0;
      const dynamicStepYaw = (crabCycle && st.crabBlend > 0.005)
        ? crabCycle.pelvisYawDelta * (hasUpperPivot ? 1.0 : 0.28) * st.crabBlend
        : 0.0;

      const crabRollDamp = hasUpperPivot ? 1.0 : lerpNum(1.0, 0.32, st.crabBlend);
      const finalPelvisYaw = pelvisYaw + baseCrabYaw + dynamicStepYaw;
      const finalPelvisRoll = pelvisRoll * crabRollDamp + st.flinchRoll * 0.25;

      st.appliedPelvisYaw = finalPelvisYaw;
      st.appliedPelvisRoll = finalPelvisRoll;

      if (soldier.bodyPivot) {
        const targetBodyY = clampNum(lowStanceDrop + crouchDrop + slideDrop + pelvisBobY, -0.38, 0.05);
        const targetLeanX = IK_CONFIG.torsoForwardLeanBaseRad
          + IK_CONFIG.torsoForwardLeanMoveRad * st.moveBlend
          + IK_CONFIG.crabPelvisLeanExtraRad * st.crabBlend
          + st.flinchPitch * 0.25
          + (hasUpperPivot ? 0.0 : st.fireKick * 0.35);

        const bodyPosAlpha = expAlpha(lerpNum(18.0, 24.0, st.crabBlend), dt);
        const bodyRotAlpha = expAlpha(lerpNum(14.0, 20.0, st.crabBlend), dt);

        soldier.bodyPivot.position.x = lerpNum(soldier.bodyPivot.position.x, pelvisSwayX + idleWave * 0.002, bodyPosAlpha);
        soldier.bodyPivot.position.y = lerpNum(soldier.bodyPivot.position.y, targetBodyY, bodyPosAlpha);
        soldier.bodyPivot.position.z = lerpNum(soldier.bodyPivot.position.z, pelvisPushZ, bodyPosAlpha);

        soldier.bodyPivot.rotation.x = lerpNum(soldier.bodyPivot.rotation.x, clampNum(targetLeanX, -0.50, 0.22), bodyRotAlpha);
        soldier.bodyPivot.rotation.y = lerpNum(soldier.bodyPivot.rotation.y, finalPelvisYaw, bodyRotAlpha);
        soldier.bodyPivot.rotation.z = lerpNum(soldier.bodyPivot.rotation.z, finalPelvisRoll, bodyRotAlpha);
      }
    }

    /**
     * 上下半身解耦（Upper-Lower Dissociation）：
     * 下盤執行併步與外跨時，上半身強反向鎖穩瞄準線與水平肩線，僅疊加開火後座與受擊硬直。
     */
    _stepUpperBody(soldier, st, dt, ctx) {
      const upperPivot = resolveUpperBodyPivot(soldier);
      if (!upperPivot) return;

      const upperAlpha = expAlpha(24.0, dt);
      const hasTarget = ctx && ctx.hasTarget !== false;
      const counterScale = hasTarget ? IK_CONFIG.crabUpperCounterYawRatio : 0.55;

      const counterYaw = -st.appliedPelvisYaw * counterScale + st.flinchYaw * 0.55;
      const counterRoll = -st.appliedPelvisRoll * 0.88 + st.flinchRoll * 0.45;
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

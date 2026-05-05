/* ============================================================
   BLADE DUEL — script.js  (v4 — Full Weapons + Advanced AI)
   ============================================================ */

const canvas = document.getElementById('canvas');
const ctx    = canvas.getContext('2d');

const GRAVITY    = 0.5;
const JUMP_FORCE = -11;
const GROUND     = 300;
const SPEED      = 3.5;

const BLOCK_COOLDOWN_FRAMES   = 120;
const PARRY_COOLDOWN_FRAMES   = 300;
const ABILITY_COOLDOWN_FRAMES = 480;
const BLOCK_STUN_FRAMES       = 60;
const PARRY_MISS_STUN_FRAMES  = 30;
const PARRY_HIT_STUN_FRAMES   = 90;
const CHIP_DURATION_FRAMES    = 300;
const SWORD_BREAK_FRAMES      = 240;
const POWER_BUFF_FRAMES       = 120;

/* ── Weapons ─────────────────────────────────────────────── */
const WEAPONS = [
  {
    id:'sword', label:'Sword',
    attackTimer:18, attackCooldown:35, dmgMult:1.0, range:38,
    abilityLabel:'Rapid Slash (Q)', desc:'5 rapid 50-dmg slashes'
  },
  {
    id:'spear', label:'Spear',
    attackTimer:14, attackCooldown:30, dmgMult:0.55, range:62,
    abilityLabel:'Charge Thrust (Q)', desc:'Lunge — 40 dmg/hit, long range'
  },
  {
    id:'mace', label:'Mace',
    attackTimer:40, attackCooldown:76, dmgMult:1.75, range:34,
    abilityLabel:'Spin Deflect (Q)', desc:'Spinning — deflects hits & 40 dmg'
  },
  {
    id:'axe', label:'Axe',
    attackTimer:18, attackCooldown:35, dmgMult:1.0, range:38,
    abilityLabel:'Bleed Swing (Q)', desc:'30-dmg + 5hp/s bleed for 5s'
  },
  {
    id:'bow', label:'Bow',
    attackTimer:0, attackCooldown:15, dmgMult:1.0, range:0,
    abilityLabel:'Arrow Rain (Q)', desc:'Rain of 15-dmg arrows from above'
  },
];

/* ── AI Difficulty — very differentiated ─────────────────── */
const AI_LEVELS = {
  easy: {
    reactionDist:240, attackDist:52, jumpChance:0.002,
    blockChance:0.004, parryChance:0.0,
    retreatChance:0.0, missRate:0.55,
    aggressionBias:0.25, useAbility:false,
    predictFrames:0, strafeChance:0.0,
  },
  medium: {
    reactionDist:110, attackDist:88, jumpChance:0.008,
    blockChance:0.045, parryChance:0.012,
    retreatChance:0.02, missRate:0.14,
    aggressionBias:0.62, useAbility:false,
    predictFrames:3, strafeChance:0.01,
  },
  hard: {
    reactionDist:68, attackDist:92, jumpChance:0.015,
    blockChance:0.14, parryChance:0.035,
    retreatChance:0.08, missRate:0.04,
    aggressionBias:0.88, useAbility:false,
    predictFrames:6, strafeChance:0.03,
  },
  boss: {
    reactionDist:28, attackDist:96, jumpChance:0.025,
    blockChance:0.38, parryChance:0.13,
    retreatChance:0.18, missRate:0.0,
    aggressionBias:1.0, useAbility:true,
    predictFrames:12, strafeChance:0.08,
  },
};

const PLATFORMS = [
  { x:100, y:240, w:120, h:12 },
  { x:270, y:200, w:100, h:12 },
  { x:430, y:240, w:120, h:12 },
  { x:180, y:160, w:80,  h:12 },
  { x:370, y:155, w:80,  h:12 },
];

/* ── Game state ──────────────────────────────────────────── */
let mode          = 'vs';
let aiDifficulty  = 'medium';
let p1WeaponIdx   = 0;
let gameLoop      = null;
let gameOver      = false;
let p1, p2;
let keys          = {};
let prevKeys      = {};
let msgTimer      = 0;
let projectiles   = [];
let rainArrows    = [];
let particles     = [];
let mouseX = 320, mouseY = 180;

// Secret gun cheat
let secretSeq   = [];
let gunActive   = false;
let gunCooldown = 0;
const GUN_CD    = 28;

// Boss visual pulse
let bossAlpha = 0;
let bossDir   = 1;

/* ── Mouse ───────────────────────────────────────────────── */
canvas.addEventListener('mousemove', e => {
  const r = canvas.getBoundingClientRect();
  mouseX = (e.clientX - r.left) * (canvas.width  / r.width);
  mouseY = (e.clientY - r.top)  * (canvas.height / r.height);
});

/* ── Keyboard ────────────────────────────────────────────── */
document.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code)) e.preventDefault();

  // Secret code T → O → P  (2P only)
  if (mode === '2p') {
    const map = { KeyT:'t', KeyO:'o', KeyP:'p' };
    const ch  = map[e.code];
    if (ch) {
      secretSeq.push(ch);
      if (secretSeq.length > 3) secretSeq.shift();
      if (secretSeq.join('') === 'top') {
        gunActive = true;
        showMsg('🔫 CHEAT CODE ACTIVATED! P1 has a gun!');
        secretSeq = [];
      }
    } else {
      secretSeq = [];
    }
  }
});
document.addEventListener('keyup', e => { keys[e.code] = false; });

/* ── Fighter factory ─────────────────────────────────────── */
function makeFighter(x, color, flip, weaponIdx) {
  const wp = WEAPONS[weaponIdx !== undefined ? weaponIdx : 0];
  return {
    x, y: GROUND - 48, w:28, h:48,
    vx:0, vy:0,
    hp:100, maxHp:100,
    onGround:false,
    attacking:false, attackTimer:0, attackCooldown:0,
    lastHitTime:0, healTimer:0,
    color, flip, dead:false,
    weapon: wp,
    blocking:false, parrying:false, parryActive:false,
    parryTimer:0, blockCooldown:0, parryCooldown:0,
    blockHitsInRow:0, stunTimer:0,
    swordChipped:false, chipTimer:0,
    swordBroken:false,  breakTimer:0,
    abilityCooldown:0,
    abilityActive:false, abilityTimer:0, abilityType:'',
    chargeVx:0, spinAngle:0,
    powerBuff:0,
    bleeding:false, bleedTimer:0, bleedDamageTimer:0,
    bowReload:0,
  };
}

/* ── UI builders ─────────────────────────────────────────── */
function buildWeaponUI() {
  const wrap = document.getElementById('weapon-select');
  if (!wrap) return;
  wrap.innerHTML = '<span class="ui-label">Weapon: </span>';
  WEAPONS.forEach((wp, i) => {
    const btn = document.createElement('button');
    btn.className = 'wp-btn' + (i === p1WeaponIdx ? ' active' : '');
    btn.textContent = wp.label;
    btn.title = wp.desc;
    btn.onclick = () => {
      p1WeaponIdx = i;
      document.querySelectorAll('.wp-btn').forEach((b, j) => b.classList.toggle('active', j === i));
      const hint = document.getElementById('weapon-hint');
      if (hint) hint.textContent = WEAPONS[i].abilityLabel + ' — ' + WEAPONS[i].desc;
    };
    wrap.appendChild(btn);
  });
  const hint = document.getElementById('weapon-hint');
  if (hint) hint.textContent = WEAPONS[p1WeaponIdx].abilityLabel + ' — ' + WEAPONS[p1WeaponIdx].desc;
}

function buildDifficultyUI() {
  const wrap = document.getElementById('difficulty-select');
  if (!wrap) return;
  wrap.innerHTML = '<span class="ui-label">Difficulty: </span>';
  ['easy','medium','hard','boss'].forEach(d => {
    const btn = document.createElement('button');
    btn.className = 'diff-btn diff-'+d + (d === aiDifficulty ? ' active' : '');
    btn.textContent = d.charAt(0).toUpperCase() + d.slice(1);
    btn.onclick = () => {
      aiDifficulty = d;
      document.querySelectorAll('.diff-btn').forEach(b => b.classList.toggle('active', b.textContent.toLowerCase() === d));
    };
    wrap.appendChild(btn);
  });
}

/* ── Start / Back ────────────────────────────────────────── */
function startGame(m) {
  mode = m;
  document.getElementById('menu').style.display    = 'none';
  document.getElementById('gameArea').style.display = 'flex';

  const isVS = mode === 'vs';
  document.getElementById('p1name').textContent = isVS ? 'YOU' : 'PLAYER 1';
  document.getElementById('p2name').textContent = isVS ? 'CPU' : 'PLAYER 2';
  document.getElementById('p2hp').style.background = isVS ? '#c84b4b' : '#4b8cc8';

  p1 = makeFighter(120, '#c8a84b', false, isVS ? p1WeaponIdx : 0);
  p2 = makeFighter(480, '#4b8cc8', true,  0);

  projectiles = []; rainArrows = []; particles = [];
  gunActive = false; gunCooldown = 0; secretSeq = [];
  bossAlpha = 0; bossDir = 1;

  const hint = isVS
    ? 'A/D move · W jump · Space attack · F block · R parry · Q ability  |  Bow: aim with mouse'
    : 'P1: A/D · W · S atk · E block · R parry    P2: ←/→ · ↑ · ↓ atk · K block · L parry  |  🤫 secret…';
  document.getElementById('controls-hint').textContent = hint;

  gameOver = false; keys = {}; prevKeys = {}; msgTimer = 0;
  document.getElementById('msg').textContent = '';

  if (gameLoop) cancelAnimationFrame(gameLoop);
  loop();
}

function backToMenu() {
  if (gameLoop) cancelAnimationFrame(gameLoop);
  gameLoop = null;
  document.getElementById('menu').style.display    = 'flex';
  document.getElementById('gameArea').style.display = 'none';
  document.getElementById('msg').textContent = '';
}

/* ── Physics ─────────────────────────────────────────────── */
function onPlatform(f, plat) {
  return f.x+f.w > plat.x && f.x < plat.x+plat.w &&
         f.y+f.h > plat.y && f.y+f.h < plat.y+plat.h+8 && f.vy >= 0;
}
function resolvePhysics(f) {
  f.onGround = false;
  if (f.y + f.h >= GROUND) { f.y = GROUND - f.h; f.vy = 0; f.onGround = true; }
  for (const p of PLATFORMS) {
    if (onPlatform(f, p)) { f.y = p.y - f.h; f.vy = 0; f.onGround = true; break; }
  }
  f.x = Math.max(0, Math.min(canvas.width - f.w, f.x));
}
function resolveCollision() {
  if (p1.dead || p2.dead) return;
  const overlap = (p1.x + p1.w) - p2.x;
  if (overlap > 0 && p1.x < p2.x) { p1.x -= overlap/2; p2.x += overlap/2; }
}

/* ── Ability activation ──────────────────────────────────── */
function activateAbility(f, target) {
  if (f.abilityCooldown > 0 || f.abilityActive) return;
  f.abilityCooldown = ABILITY_COOLDOWN_FRAMES;
  f.abilityActive   = true;
  f.blocking = false; f.parrying = false;

  const id = f.weapon.id;
  if (id === 'sword') {
    f.abilityType = 'slash'; f.abilityTimer = 90;
    showMsg('⚔️ RAPID SLASH!');
  } else if (id === 'spear') {
    f.abilityType = 'charge'; f.abilityTimer = 55;
    f.chargeVx = f.flip ? -11 : 11;
    showMsg('🏹 SPEAR CHARGE!');
  } else if (id === 'mace') {
    f.abilityType = 'spin'; f.abilityTimer = 85; f.spinAngle = 0;
    showMsg('🌀 MACE SPIN DEFLECT!');
  } else if (id === 'axe') {
    f.abilityType = 'bleed'; f.abilityTimer = 22;
    showMsg('🪓 AXE BLEED SWING!');
  } else if (id === 'bow') {
    f.abilityType = 'rain'; f.abilityTimer = 60;
    for (let i = 0; i < 9; i++) {
      rainArrows.push({
        x: 30 + i*72 + (Math.random()-0.5)*25,
        y: -20 - Math.random()*40,
        vy: 5 + Math.random()*3,
        active: true, dmg: 15
      });
    }
    showMsg('🌧 ARROW RAIN!');
  }
}

/* ── Bow fire ────────────────────────────────────────────── */
function fireBowArrow(f, isAI) {
  if (f.bowReload > 0 || f.swordBroken) return;
  const ox = f.x + f.w/2, oy = f.y + f.h/2;
  let tx, ty;
  if (isAI) { tx = p1.x + p1.w/2; ty = p1.y + p1.h/2; }
  else       { tx = mouseX;         ty = mouseY; }
  const dx = tx-ox, dy = ty-oy, dist = Math.sqrt(dx*dx+dy*dy)||1;
  const spd = 10;
  projectiles.push({
    x:ox, y:oy, vx:(dx/dist)*spd, vy:(dy/dist)*spd,
    owner:f, dmg: Math.floor(Math.random()*11)+10,
    fromAbility:false, type:'arrow',
  });
  f.bowReload = f.weapon.attackCooldown;
}

/* ── Gun fire (cheat code, 2P only) ─────────────────────── */
function fireGun(shooter, target) {
  if (gunCooldown > 0) return;
  const ox = shooter.x + shooter.w/2, oy = shooter.y + shooter.h/2;
  const tx = target.x  + target.w/2,  ty = target.y  + target.h/2;
  const dx = tx-ox, dy = ty-oy, dist = Math.sqrt(dx*dx+dy*dy)||1;
  projectiles.push({ x:ox, y:oy, vx:(dx/dist)*20, vy:(dy/dist)*20, owner:shooter, dmg:30, type:'bullet' });
  gunCooldown = GUN_CD;
  spawnParticles(ox, oy, '#ffee88', 5);
}

/* ── Ability hit helper ──────────────────────────────────── */
function abilityHit(attacker, target, dmg) {
  if (target.dead) return false;
  const range = attacker.weapon.range + 12;
  const ax = attacker.flip ? attacker.x - range : attacker.x + attacker.w;
  const ay = attacker.y + 8;
  if (!(ax < target.x+target.w && ax+range > target.x && ay < target.y+target.h && ay+26 > target.y)) return false;

  if (target.parrying && target.parryActive) {
    target.parrying = false; target.parryActive = false; target.parryTimer = 0;
    attacker.stunTimer = PARRY_HIT_STUN_FRAMES;
    attacker.abilityActive = false; attacker.abilityTimer = 0;
    showMsg('🌀 ABILITY PARRIED!');
    return false;
  }
  if (target.blocking) {
    target.blockHitsInRow++;
    if (target.blockHitsInRow >= 3) {
      target.blocking = false; target.blockHitsInRow = 0;
      target.stunTimer = BLOCK_STUN_FRAMES;
      showMsg('💢 GUARD BROKEN by ability!');
    }
    return false;
  }

  let finalDmg = dmg;
  if (attacker.powerBuff > 0) finalDmg = Math.round(finalDmg * 1.5);
  target.hp = Math.max(0, target.hp - finalDmg);
  target.lastHitTime = Date.now();
  if (target.hp <= 0) target.dead = true;
  attacker.powerBuff = POWER_BUFF_FRAMES;
  spawnParticles(target.x+target.w/2, target.y+target.h/3, '#ff8800', 8);
  return true;
}

/* ── Main fighter update ─────────────────────────────────── */
function update(f, opponent, moveL, moveR, doJump, doAtk, doBlock, doParry, doAbility) {
  if (f.dead) return;

  if (f.blockCooldown   > 0) f.blockCooldown--;
  if (f.parryCooldown   > 0) f.parryCooldown--;
  if (f.abilityCooldown > 0) f.abilityCooldown--;
  if (f.powerBuff       > 0) f.powerBuff--;
  if (f.chipTimer       > 0) { f.chipTimer--;  if (!f.chipTimer)  f.swordChipped = false; }
  if (f.breakTimer      > 0) { f.breakTimer--; if (!f.breakTimer) f.swordBroken  = false; }
  if (f.bowReload       > 0) f.bowReload--;

  // Bleed tick
  if (f.bleeding) {
    f.bleedDamageTimer++;
    if (f.bleedDamageTimer >= 60) {
      f.bleedDamageTimer = 0;
      f.hp = Math.max(0, f.hp - 5);
      if (f.hp <= 0) f.dead = true;
      spawnParticles(f.x+f.w/2, f.y, '#cc2222', 4);
    }
    f.bleedTimer--;
    if (f.bleedTimer <= 0) { f.bleeding = false; f.bleedTimer = 0; showMsg('🩸 Bleed stopped!'); }
  }

  // Passive heal (needs 2s no damage, resets bleed)
  const now = Date.now();
  if (!f.bleeding && now - f.lastHitTime > 2000 && f.hp < f.maxHp) {
    f.healTimer += 1/60;
    if (f.healTimer >= 1) { f.healTimer = 0; f.hp = Math.min(f.maxHp, f.hp+4); }
  } else if (now - f.lastHitTime <= 2000) {
    f.healTimer = 0;
  }

  // ── STUN ────────────────────────────────────────────────
  if (f.stunTimer > 0) {
    f.stunTimer--;
    f.vy += GRAVITY; f.x += f.vx*0.3; f.y += f.vy;
    resolvePhysics(f);
    if (f.attackTimer > 0) f.attackTimer--;
    f.attacking = false; f.blocking = false; f.parrying = false; f.parryActive = false;
    if (f.abilityActive && f.abilityType !== 'rain') { f.abilityActive = false; f.abilityTimer = 0; }
    return;
  }

  // ── ABILITY TICK ─────────────────────────────────────────
  if (f.abilityActive) {
    f.abilityTimer--;

    if (f.abilityType === 'slash') {
      f.vx *= 0.75;
      if (f.abilityTimer % 12 === 0) {
        f.attacking = true; f.attackTimer = 6;
        abilityHit(f, opponent, 50);
      }
    } else if (f.abilityType === 'charge') {
      f.x += f.chargeVx;
      f.flip = (f.chargeVx < 0);
      f.attacking = true; f.attackTimer = 3;
      abilityHit(f, opponent, 40);
    } else if (f.abilityType === 'spin') {
      f.spinAngle += 0.28;
      f.vx *= 0.65;
      f.attacking = true; f.attackTimer = 3;
      const dx2 = Math.abs(f.x - opponent.x);
      if (dx2 < 65) abilityHit(f, opponent, 40);
      // Deflect incoming projectiles
      projectiles = projectiles.filter(pr => {
        if (pr.owner !== f) {
          const pdx = Math.abs(pr.x-(f.x+f.w/2)), pdy = Math.abs(pr.y-(f.y+f.h/2));
          if (pdx < 52 && pdy < 42) { spawnParticles(pr.x, pr.y, '#88ffff', 6); return false; }
        }
        return true;
      });
    } else if (f.abilityType === 'bleed') {
      if (f.abilityTimer === 16) {
        f.attacking = true; f.attackTimer = 5;
        const hit = abilityHit(f, opponent, 30);
        if (hit) {
          opponent.bleeding = true;
          opponent.bleedTimer = 300;
          opponent.bleedDamageTimer = 0;
          opponent.lastHitTime = Date.now();
          showMsg('🩸 BLEEDING! 5hp/s for 5s!');
        }
      }
    }
    // 'rain' just spawns arrows above and lets them fall

    if (f.abilityTimer <= 0) { f.abilityActive = false; f.attacking = false; }
    if (f.abilityType !== 'rain') {
      f.vy += GRAVITY; f.x += f.vx; f.y += f.vy;
      resolvePhysics(f);
      return;
    }
  }

  // ── PARRY ─────────────────────────────────────────────
  if (doParry && f.parryCooldown === 0 && !doAtk && !f.parrying) {
    f.parrying = true; f.parryActive = true;
    f.parryTimer = 12; f.parryCooldown = PARRY_COOLDOWN_FRAMES;
    f.blocking = false;
  }
  if (f.parryActive) {
    if (f.parryTimer > 0) { f.parryTimer--; }
    else {
      f.parrying = false; f.parryActive = false;
      f.stunTimer = PARRY_MISS_STUN_FRAMES;
      showMsg('❌ Whiffed parry — stunned 0.5s!');
    }
  }

  // ── BLOCK ──────────────────────────────────────────────
  if (doBlock && !f.parrying && f.blockCooldown === 0 && !doAtk) {
    f.blocking = true;
  } else if (!doBlock) {
    if (f.blocking) { f.blocking = false; f.blockHitsInRow = 0; }
  }
  if (doBlock && f.blockCooldown > 0) f.blocking = false;

  // ── ABILITY (Q, VS mode only) ──────────────────────────
  if (doAbility && mode === 'vs' && f.abilityCooldown === 0 && !f.abilityActive) {
    activateAbility(f, opponent);
  }

  // ── MOVEMENT ───────────────────────────────────────────
  if (!f.parrying) {
    if      (moveL) { f.vx = -SPEED; f.flip = true; }
    else if (moveR) { f.vx =  SPEED; f.flip = false; }
    else            { f.vx *= 0.7; }
  } else { f.vx *= 0.5; }

  if (doJump && f.onGround && !f.parrying) { f.vy = JUMP_FORCE; f.onGround = false; }

  // ── ATTACK ─────────────────────────────────────────────
  if (f.attackCooldown > 0) f.attackCooldown--;
  if (f.attackTimer    > 0) { f.attackTimer--; f.attacking = true; }
  else                      { f.attacking = false; }

  if (doAtk && f.attackCooldown === 0 && !f.swordBroken) {
    const wp = f.weapon;
    if (wp.id === 'bow') {
      fireBowArrow(f, false);
    } else {
      f.attacking = true;
      f.attackTimer    = wp.attackTimer;
      f.attackCooldown = wp.attackCooldown;
      f.blocking = false;
      if (f.parrying) { f.parrying = false; f.parryActive = false; f.parryTimer = 0; }
    }
  }

  // ── GUN cheat (2P only) ────────────────────────────────
  if (gunActive && f === p1 && mode === '2p' && doAtk) {
    fireGun(f, opponent);
  }

  f.vy += GRAVITY; f.x += f.vx; f.y += f.vy;
  resolvePhysics(f);
}

/* ── Normal melee hit ────────────────────────────────────── */
function checkHit(attacker, target) {
  if (!attacker.attacking || target.dead || attacker.dead) return;
  if (attacker.weapon.id === 'bow') return;

  const range = attacker.weapon.range;
  const ax = attacker.flip ? attacker.x - range : attacker.x + attacker.w;
  const aw = range, ah = 26, ay = attacker.y + 8;

  if (!(ax < target.x+target.w && ax+aw > target.x && ay < target.y+target.h && ay+ah > target.y)) return;

  // Mace spin deflects incoming melee
  if (target.abilityActive && target.abilityType === 'spin') {
    attacker.stunTimer = 18;
    attacker.attacking = false; attacker.attackTimer = 0;
    spawnParticles(target.x+target.w/2, target.y+target.h/2, '#88ffff', 6);
    showMsg('🌀 Mace spin deflected the attack!');
    return;
  }

  // PARRY
  if (target.parrying && target.parryActive && target.parryTimer > 0) {
    target.parrying = false; target.parryActive = false; target.parryTimer = 0;
    attacker.attacking = false; attacker.attackTimer = 0;
    if (Math.random() < 0.01) {
      attacker.swordBroken = true; attacker.breakTimer = SWORD_BREAK_FRAMES;
      showMsg('💔 SWORD SHATTERED on parry! Disarmed 4s!');
    } else { showMsg('🌀 PERFECT PARRY! Attacker stunned 1.5s!'); }
    attacker.stunTimer = PARRY_HIT_STUN_FRAMES;
    return;
  }

  // BLOCK
  if (target.blocking) {
    attacker.attacking = false; attacker.attackTimer = 0;
    if (!attacker.swordBroken && !attacker.swordChipped && Math.random() < 0.05) {
      attacker.swordChipped = true; attacker.chipTimer = CHIP_DURATION_FRAMES;
      showMsg('🔩 Sword chipped on shield! Half dmg 5s!');
    }
    target.blockCooldown = BLOCK_COOLDOWN_FRAMES;
    target.blocking = false;
    target.blockHitsInRow++;
    if (target.blockHitsInRow >= 3) {
      target.blockHitsInRow = 0; target.stunTimer = BLOCK_STUN_FRAMES;
      showMsg('💢 GUARD BROKEN! Stunned 1s!');
    } else { showMsg('🛡 BLOCKED! (' + target.blockHitsInRow + '/3)'); }
    return;
  }

  // NORMAL HIT
  target.blockHitsInRow = 0;
  const crit = Math.random() < 0.02;
  let baseDmg = crit ? 50 : Math.floor(Math.random()*11)+10;
  baseDmg = Math.round(baseDmg * attacker.weapon.dmgMult);
  if (attacker.swordChipped) baseDmg = Math.round(baseDmg * 0.5);
  if (attacker.powerBuff > 0) baseDmg = Math.round(baseDmg * 1.5);

  target.hp = Math.max(0, target.hp - baseDmg);
  target.lastHitTime = Date.now();
  attacker.attacking = false; attacker.attackTimer = 0;
  spawnParticles(target.x+target.w/2, target.y+target.h/2, crit ? '#ff4400' : '#ffaa00', crit ? 12 : 5);
  showMsg(crit ? '💥 CRITICAL HIT! -'+baseDmg : '-'+baseDmg+' dmg');
  if (target.hp <= 0) target.dead = true;
}

/* ── Projectile update ───────────────────────────────────── */
function updateProjectiles() {
  projectiles = projectiles.filter(pr => {
    pr.x += pr.vx; pr.y += pr.vy;
    if (pr.type === 'arrow') pr.vy += 0.15;
    if (pr.x < 0 || pr.x > canvas.width || pr.y > canvas.height+20 || pr.y < -60) return false;

    for (const t of [p1, p2]) {
      if (t === pr.owner || t.dead) continue;
      if (pr.x > t.x && pr.x < t.x+t.w && pr.y > t.y && pr.y < t.y+t.h) {
        if (t.abilityActive && t.abilityType === 'spin') {
          spawnParticles(pr.x, pr.y, '#88ffff', 6); return false;
        }
        if (t.blocking && pr.type === 'arrow') {
          showMsg('🛡 Arrow blocked!'); spawnParticles(pr.x, pr.y, '#88ddff', 4); return false;
        }
        let dmg = pr.dmg;
        if (pr.owner && pr.owner.powerBuff > 0) dmg = Math.round(dmg * 1.5);
        t.hp = Math.max(0, t.hp - dmg);
        t.lastHitTime = Date.now();
        spawnParticles(pr.x, pr.y, pr.type === 'bullet' ? '#ffee00' : '#ff8800', 7);
        showMsg((pr.type==='bullet'?'🔫':'🏹') + ' -'+dmg+' dmg');
        if (t.hp <= 0) t.dead = true;
        if (pr.owner) pr.owner.powerBuff = POWER_BUFF_FRAMES;
        return false;
      }
    }
    return true;
  });

  rainArrows = rainArrows.filter(ar => {
    ar.y += ar.vy;
    if (ar.y > GROUND+20) return false;
    for (const t of [p1, p2]) {
      if (!t.dead && ar.x > t.x && ar.x < t.x+t.w && ar.y > t.y && ar.y < t.y+t.h) {
        if (!t.blocking) {
          t.hp = Math.max(0, t.hp - ar.dmg);
          t.lastHitTime = Date.now();
          spawnParticles(ar.x, ar.y, '#ff8800', 4);
          showMsg('🌧 Rain arrow -'+ar.dmg);
          if (t.hp <= 0) t.dead = true;
        }
        return false;
      }
    }
    return true;
  });
}

/* ── Particles ───────────────────────────────────────────── */
function spawnParticles(x, y, color, count) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x, y, vx:(Math.random()-0.5)*5, vy:(Math.random()-2)*4,
      life:30, maxLife:30, color,
    });
  }
}
function updateParticles() {
  particles = particles.filter(p => {
    p.x += p.vx; p.y += p.vy; p.vy += 0.2; p.life--; return p.life > 0;
  });
}

/* ── Advanced AI ─────────────────────────────────────────── */
function aiUpdate(ai, player) {
  const lvl = AI_LEVELS[aiDifficulty];

  // Easy AI: randomly does nothing
  if (Math.random() < lvl.missRate) {
    return { moveL:false, moveR:false, doJump:false, doAtk:false, doBlock:false, doParry:false, doAbility:false };
  }

  const dx  = player.x - ai.x;
  const adx = Math.abs(dx);

  // Boss: predict where player will be
  const predictX = player.x + player.vx * lvl.predictFrames;
  const predDx   = predictX - ai.x;

  // Boss: track if player is about to attack (wind-up)
  const playerAboutToAttack = player.attackTimer > 0 || player.abilityActive;

  // Parry (highest priority reaction)
  const doParry = playerAboutToAttack && adx < lvl.attackDist + 25
    && ai.parryCooldown === 0 && !ai.abilityActive
    && Math.random() < lvl.parryChance;

  // Block
  const doBlock = playerAboutToAttack && adx < lvl.attackDist + 15
    && ai.blockCooldown === 0 && !doParry && !ai.abilityActive
    && Math.random() < lvl.blockChance;

  // Boss uses ability
  const doAbility = lvl.useAbility && ai.abilityCooldown === 0 && !ai.abilityActive
    && adx < 100 && Math.random() < 0.025;

  // Low HP retreat
  const lowHp      = ai.hp < 28;
  const doRetreat  = lowHp && Math.random() < lvl.retreatChance;

  // Boss: strafe/jump unpredictably to confuse player
  const doStrafe = Math.random() < lvl.strafeChance;

  let moveL = false, moveR = false;
  if (doRetreat) {
    moveL = dx > 0; moveR = dx < 0;
  } else if (doStrafe) {
    moveL = Math.random() < 0.5; moveR = !moveL;
  } else if (!doBlock && !doParry && !ai.abilityActive) {
    if (adx > lvl.reactionDist * 0.35) {
      moveL = predDx < 0; moveR = predDx > 0;
    } else if (adx < 40 && aiDifficulty !== 'easy') {
      // Back up slightly to get attack angle
      moveL = dx > 0; moveR = dx < 0;
    }
  }

  // Bow AI: kite to maintain range
  if (ai.weapon.id === 'bow') {
    if (adx < 130) { moveL = dx > 0; moveR = dx < 0; }
    else { moveL = false; moveR = false; }
  }

  const doAtk = adx < lvl.attackDist && ai.attackCooldown === 0
    && !doBlock && !doParry && !ai.abilityActive && !ai.swordBroken
    && Math.random() < lvl.aggressionBias;

  // Boss: jump more aggressively and to close distance fast
  const doJump = ai.onGround && (
    (adx < 75 && player.y < ai.y - 35 && Math.random() < lvl.jumpChance * 4)
    || Math.random() < lvl.jumpChance
    || (aiDifficulty === 'boss' && adx > 180 && Math.random() < 0.03)
  );

  return { moveL, moveR, doJump, doAtk, doBlock, doParry, doAbility };
}

/* ── HUD ─────────────────────────────────────────────────── */
function showMsg(text) {
  document.getElementById('msg').textContent = text;
  msgTimer = 155;
}
function getStatusIcons(f) {
  let s = '';
  if (f.stunTimer   > 0) s += '💫 ';
  if (f.blocking)        s += '🛡 ';
  if (f.parrying)        s += '🌀 ';
  if (f.swordBroken)     s += '💔 ';
  if (f.swordChipped)    s += '🔩 ';
  if (f.bleeding)        s += '🩸 ';
  if (f.powerBuff   > 0) s += '⚡ ';
  if (f.abilityActive)   s += '✨ ';
  return s.trim();
}
function updateCooldownBar(id, current, max) {
  const el = document.getElementById(id);
  if (el) el.style.width = (current > 0 ? (current/max)*100 : 0) + '%';
}
function updateHUD() {
  const p1pct = Math.max(0,(p1.hp/p1.maxHp)*100);
  const p2pct = Math.max(0,(p2.hp/p2.maxHp)*100);
  document.getElementById('p1hp').style.width     = p1pct+'%';
  document.getElementById('p2hp').style.width     = p2pct+'%';
  document.getElementById('p1hptext').textContent = Math.ceil(p1.hp)+' / 100';
  document.getElementById('p2hptext').textContent = Math.ceil(p2.hp)+' / 100';
  document.getElementById('p1status').textContent = getStatusIcons(p1);
  document.getElementById('p2status').textContent = getStatusIcons(p2);
  updateCooldownBar('p1-block-cd',   p1.blockCooldown,   BLOCK_COOLDOWN_FRAMES);
  updateCooldownBar('p1-parry-cd',   p1.parryCooldown,   PARRY_COOLDOWN_FRAMES);
  updateCooldownBar('p1-ability-cd', p1.abilityCooldown, ABILITY_COOLDOWN_FRAMES);
  updateCooldownBar('p2-block-cd',   p2.blockCooldown,   BLOCK_COOLDOWN_FRAMES);
  updateCooldownBar('p2-parry-cd',   p2.parryCooldown,   PARRY_COOLDOWN_FRAMES);
  updateCooldownBar('p2-ability-cd', p2.abilityCooldown, ABILITY_COOLDOWN_FRAMES);
}

/* ── Drawing ─────────────────────────────────────────────── */
function drawWeapon(f) {
  const wp  = f.weapon;
  const atk = f.attacking || f.abilityActive;

  if (f.swordBroken && wp.id !== 'bow') {
    ctx.strokeStyle='#555'; ctx.lineWidth=3;
    ctx.beginPath(); ctx.moveTo(f.w/2-2,2); ctx.lineTo(f.w/2+6,-6); ctx.stroke();
    return;
  }

  if (wp.id === 'sword') {
    const col = f.swordChipped ? '#cc8800' : '#ffe04b';
    ctx.strokeStyle = col; ctx.lineWidth = 3;
    if (atk) {
      ctx.beginPath(); ctx.moveTo(f.w/2,-4); ctx.lineTo(f.w/2+38,10); ctx.stroke();
      ctx.fillStyle=col; ctx.beginPath(); ctx.arc(f.w/2+38,10,5,0,Math.PI*2); ctx.fill();
      // cross-guard
      ctx.strokeStyle='#aaa'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(f.w/2+2,-8); ctx.lineTo(f.w/2+2,4); ctx.stroke();
    } else {
      ctx.strokeStyle = f.swordChipped?'#b8860b':'#aaa'; ctx.lineWidth=3;
      ctx.beginPath(); ctx.moveTo(f.w/2-2,2); ctx.lineTo(f.w/2+20,-22); ctx.stroke();
      ctx.strokeStyle='#888'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(f.w/2-6,6); ctx.lineTo(f.w/2+2,-2); ctx.stroke();
    }

  } else if (wp.id === 'spear') {
    // Shaft
    ctx.strokeStyle = '#7a5530'; ctx.lineWidth = 2.5;
    const tipX = atk ? f.w/2+62 : f.w/2+55;
    ctx.beginPath(); ctx.moveTo(-f.w/2+6, 6); ctx.lineTo(tipX, -4); ctx.stroke();
    // Spear tip
    const tipCol = f.swordChipped ? '#cc8800' : '#ddeeff';
    ctx.fillStyle = tipCol; ctx.strokeStyle = '#aaccee'; ctx.lineWidth=1;
    ctx.beginPath();
    ctx.moveTo(tipX,-4);
    ctx.lineTo(tipX+14,-10);
    ctx.lineTo(tipX+14,2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Side blades for head detail
    ctx.strokeStyle='#aaccee'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(tipX,-4); ctx.lineTo(tipX+6,-12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tipX,-4); ctx.lineTo(tipX+6,4);   ctx.stroke();

  } else if (wp.id === 'mace') {
    // Handle
    ctx.strokeStyle='#888'; ctx.lineWidth=3;
    const hx = f.w/2+20, hy = -14;
    ctx.beginPath(); ctx.moveTo(f.w/2-4, 4); ctx.lineTo(hx, hy); ctx.stroke();
    // Head wrap
    ctx.fillStyle='#777'; ctx.beginPath(); ctx.arc(hx,hy,9,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#999'; ctx.beginPath(); ctx.arc(hx,hy,6,0,Math.PI*2); ctx.fill();
    // Spikes / flanges (mace look)
    ctx.strokeStyle='#bbb'; ctx.lineWidth=2;
    const spikeCount = 6;
    for (let i=0; i<spikeCount; i++) {
      const a = (i/spikeCount)*Math.PI*2 + (f.abilityActive ? f.spinAngle : 0);
      const ix = hx+Math.cos(a)*9, iy = hy+Math.sin(a)*9;
      const ox2 = hx+Math.cos(a)*15, oy2 = hy+Math.sin(a)*15;
      ctx.beginPath(); ctx.moveTo(ix,iy); ctx.lineTo(ox2,oy2); ctx.stroke();
    }
    if (f.abilityActive && f.abilityType==='spin') {
      ctx.strokeStyle='rgba(180,220,255,0.45)'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.arc(f.w/2, 0, 36, 0, Math.PI*2); ctx.stroke();
    }

  } else if (wp.id === 'axe') {
    const aCol = f.swordChipped?'#cc8800':'#8ab4c8';
    ctx.strokeStyle='#8B5E3C'; ctx.lineWidth=3;
    if (atk) {
      ctx.beginPath(); ctx.moveTo(f.w/2,-4); ctx.lineTo(f.w/2+32,6); ctx.stroke();
      // Axe head
      ctx.fillStyle=aCol; ctx.strokeStyle='#6a94a8'; ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.moveTo(f.w/2+26,-2);
      ctx.lineTo(f.w/2+44,-16);
      ctx.lineTo(f.w/2+44,18);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      // Beard of the axe
      ctx.fillStyle=aCol;
      ctx.beginPath();
      ctx.moveTo(f.w/2+44,10);
      ctx.lineTo(f.w/2+52,22);
      ctx.lineTo(f.w/2+44,22);
      ctx.closePath(); ctx.fill();
    } else {
      ctx.strokeStyle='#5a3a1a'; ctx.lineWidth=3;
      ctx.beginPath(); ctx.moveTo(f.w/2-2,4); ctx.lineTo(f.w/2+16,-18); ctx.stroke();
      ctx.fillStyle=f.swordChipped?'#b8860b':'#6a94a8'; ctx.strokeStyle='#5a84a0'; ctx.lineWidth=1.5;
      ctx.beginPath();
      ctx.moveTo(f.w/2+10,-14);
      ctx.lineTo(f.w/2+22,-26);
      ctx.lineTo(f.w/2+22,-4);
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }

  } else if (wp.id === 'bow') {
    ctx.strokeStyle='#8B5E3C'; ctx.lineWidth=3;
    const bowX = f.w/2+6;
    ctx.beginPath(); ctx.arc(bowX,0,18,-Math.PI*0.55,Math.PI*0.55,false); ctx.stroke();
    ctx.strokeStyle='#e8e8c8'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(bowX-3,-15); ctx.lineTo(bowX-3,15); ctx.stroke();
    if (f.bowReload === 0) {
      ctx.strokeStyle='#c8a84b'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(bowX+4,-3); ctx.lineTo(bowX+28,-3); ctx.stroke();
      ctx.fillStyle='#c8a84b';
      ctx.beginPath(); ctx.moveTo(bowX+28,-3); ctx.lineTo(bowX+22,-6); ctx.lineTo(bowX+22,0); ctx.closePath(); ctx.fill();
    }
  }

  // Gun overlay (cheat)
  if (gunActive && f === p1) {
    ctx.fillStyle='#444'; ctx.strokeStyle='#777'; ctx.lineWidth=1.5;
    ctx.fillRect(f.w/2+2,-5,22,10);
    ctx.beginPath(); ctx.moveTo(f.w/2+24,-4); ctx.lineTo(f.w/2+32,-4); ctx.stroke();
  }
}

function drawFighter(f) {
  if (f.dead) return;
  const stunFlash = f.stunTimer > 0 && Math.floor(f.stunTimer/4)%2===0;
  const col = stunFlash ? '#555' : f.color;

  ctx.save();
  ctx.translate(f.x + f.w/2, f.y + f.h/2);
  if (f.flip) ctx.scale(-1,1);

  if (f.powerBuff > 0) { ctx.shadowColor='#ffaa00'; ctx.shadowBlur=16; }

  // Body
  ctx.fillStyle = col;
  ctx.fillRect(-f.w/2,-f.h/2,f.w,f.h);
  ctx.shadowBlur = 0;

  // Head
  ctx.fillStyle='#e8c89a';
  ctx.beginPath(); ctx.arc(0,-f.h/2-8,10,0,Math.PI*2); ctx.fill();

  // Bleed tint
  if (f.bleeding) {
    ctx.fillStyle='rgba(200,0,0,0.22)';
    ctx.fillRect(-f.w/2,-f.h/2,f.w,f.h);
  }

  // Block shield
  if (f.blocking) {
    ctx.fillStyle='rgba(100,180,255,0.38)'; ctx.strokeStyle='#88ccff'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.ellipse(-f.w/2-9,0,10,23,0,0,Math.PI*2);
    ctx.fill(); ctx.stroke();
  }

  // Parry ring
  if (f.parrying && f.parryActive) {
    ctx.strokeStyle='rgba(255,220,50,0.9)'; ctx.lineWidth=3;
    ctx.beginPath(); ctx.arc(0,0,f.w+5,0,Math.PI*2); ctx.stroke();
    ctx.strokeStyle='rgba(255,180,0,0.28)'; ctx.lineWidth=10;
    ctx.beginPath(); ctx.arc(0,0,f.w+5,0,Math.PI*2); ctx.stroke();
  }

  // Aim line for bow
  if (f.weapon.id==='bow' && f===p1 && mode==='vs') {
    const ox=f.x+f.w/2, oy=f.y+f.h/2;
    const dxA=mouseX-ox, dyA=mouseY-oy, dA=Math.sqrt(dxA*dxA+dyA*dyA)||1;
    ctx.restore();
    ctx.save();
    ctx.translate(f.x+f.w/2, f.y+f.h/2);
    ctx.strokeStyle='rgba(200,168,75,0.22)'; ctx.lineWidth=1; ctx.setLineDash([4,7]);
    ctx.beginPath(); ctx.moveTo(0,0); ctx.lineTo(dxA/dA*90, dyA/dA*90); ctx.stroke();
    ctx.setLineDash([]);
  }

  drawWeapon(f);
  ctx.restore();
}

function drawProjectiles() {
  projectiles.forEach(pr => {
    if (pr.type === 'bullet') {
      ctx.fillStyle='#ffee33';
      ctx.beginPath(); ctx.arc(pr.x,pr.y,4,0,Math.PI*2); ctx.fill();
      ctx.fillStyle='rgba(255,220,0,0.28)';
      ctx.beginPath(); ctx.arc(pr.x,pr.y,8,0,Math.PI*2); ctx.fill();
    } else {
      const angle = Math.atan2(pr.vy,pr.vx);
      ctx.save(); ctx.translate(pr.x,pr.y); ctx.rotate(angle);
      ctx.strokeStyle='#c8a84b'; ctx.lineWidth=2;
      ctx.beginPath(); ctx.moveTo(-10,0); ctx.lineTo(10,0); ctx.stroke();
      ctx.fillStyle='#c8a84b';
      ctx.beginPath(); ctx.moveTo(10,0); ctx.lineTo(4,-3); ctx.lineTo(4,3); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  });
  rainArrows.forEach(ar => {
    ctx.save(); ctx.translate(ar.x,ar.y); ctx.rotate(Math.PI/2);
    ctx.strokeStyle='#ff8800'; ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(-9,0); ctx.lineTo(9,0); ctx.stroke();
    ctx.fillStyle='#ff8800';
    ctx.beginPath(); ctx.moveTo(9,0); ctx.lineTo(4,-3); ctx.lineTo(4,3); ctx.closePath(); ctx.fill();
    ctx.restore();
  });
}

function drawParticles() {
  particles.forEach(p => {
    ctx.globalAlpha = p.life/p.maxLife;
    ctx.fillStyle   = p.color;
    ctx.beginPath(); ctx.arc(p.x,p.y,3,0,Math.PI*2); ctx.fill();
  });
  ctx.globalAlpha = 1;
}

function drawScene() {
  ctx.clearRect(0,0,canvas.width,canvas.height);

  // Boss mode: pulsing red background
  if (mode==='vs' && aiDifficulty==='boss') {
    bossAlpha += 0.008 * bossDir;
    if (bossAlpha > 0.14) bossDir = -1;
    if (bossAlpha < 0.02) bossDir =  1;
    ctx.fillStyle = `rgba(40,0,0,${bossAlpha + 0.06})`;
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle = '#0f0608';
    ctx.fillRect(0,0,canvas.width,canvas.height);
  } else {
    ctx.fillStyle='#0d0d1a'; ctx.fillRect(0,0,canvas.width,canvas.height);
  }

  // Stars
  ctx.fillStyle='rgba(255,255,255,0.12)';
  for (let i=0;i<12;i++) ctx.fillRect(40+i*55, 12+Math.sin(i*1.3)*14, 1,1);

  // Ground
  ctx.fillStyle='#1a1a2e'; ctx.fillRect(0,GROUND,canvas.width,canvas.height);
  ctx.fillStyle='#252540'; ctx.fillRect(0,GROUND,canvas.width,4);

  // Platforms
  for (const p of PLATFORMS) {
    ctx.fillStyle='#252540'; ctx.fillRect(p.x,p.y,p.w,p.h);
    ctx.fillStyle='#3a3a60'; ctx.fillRect(p.x,p.y,p.w,3);
  }

  drawParticles();
  drawFighter(p1);
  drawFighter(p2);
  drawProjectiles();

  // Easy mode: bright cheerful tint
  if (mode==='vs' && aiDifficulty==='easy') {
    ctx.fillStyle='rgba(255,255,200,0.025)';
    ctx.fillRect(0,0,canvas.width,canvas.height);
  }
}

/* ── Main loop ───────────────────────────────────────────── */
function loop() {
  if (gameOver) { gameLoop=requestAnimationFrame(loop); drawScene(); return; }

  if (gunCooldown > 0) gunCooldown--;

  const p1moveL = keys['KeyA'];
  const p1moveR = keys['KeyD'];
  const p1jump  = keys['KeyW'];
  let p1atk, p1block, p1parry, p1ability;

  if (mode === 'vs') {
    p1atk     = keys['Space'];
    p1block   = keys['KeyF'];
    p1parry   = keys['KeyR'];
    p1ability = keys['KeyQ'] && !prevKeys['KeyQ'];
  } else {
    p1atk     = keys['KeyS'];
    p1block   = keys['KeyE'];
    p1parry   = keys['KeyR'];
    p1ability = false;
  }

  let p2moveL,p2moveR,p2jump,p2atk,p2block,p2parry,p2ability;
  if (mode === 'vs') {
    const ai = aiUpdate(p2,p1);
    p2moveL=ai.moveL; p2moveR=ai.moveR; p2jump=ai.doJump;
    p2atk=ai.doAtk;   p2block=ai.doBlock; p2parry=ai.doParry;
    p2ability=ai.doAbility;
    if (p2.weapon.id==='bow' && p2atk) fireBowArrow(p2, true);
  } else {
    p2moveL=keys['ArrowLeft']; p2moveR=keys['ArrowRight'];
    p2jump=keys['ArrowUp'];    p2atk=keys['ArrowDown'];
    p2block=keys['KeyK'];      p2parry=keys['KeyL'];
    p2ability=false;
  }

  update(p1,p2,p1moveL,p1moveR,p1jump,p1atk,p1block,p1parry,p1ability);
  update(p2,p1,p2moveL,p2moveR,p2jump,p2atk,p2block,p2parry,p2ability);

  resolveCollision();
  checkHit(p1,p2);
  checkHit(p2,p1);
  updateProjectiles();
  updateParticles();

  prevKeys = {...keys};

  if (msgTimer > 0) { msgTimer--; if (!msgTimer) document.getElementById('msg').textContent=''; }

  if ((p1.dead||p2.dead) && !gameOver) {
    gameOver = true;
    const winner = p1.dead
      ? (mode==='vs' ? 'CPU WINS' : 'PLAYER 2 WINS')
      : (mode==='vs' ? 'YOU WIN!' : 'PLAYER 1 WINS');
    showMsg('🏆 '+winner+' — Back to Menu to play again');
  }

  updateHUD(); drawScene();
  gameLoop = requestAnimationFrame(loop);
}

buildWeaponUI();
buildDifficultyUI();

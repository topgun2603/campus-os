'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { memo, type ReactNode } from 'react';

/**
 * The school, drawn with its front wall taken off. Each room draws itself at its
 * place on one 1600 x 1000 sheet, so the sticky scene can zoom to it and the
 * phone can crop to it with nothing but a viewBox. Colours live in world.css.
 */
const v = (name: string) => `var(--sch-${name})`;

export type RoomKey = 'office' | 'accounts' | 'classroom' | 'staff' | 'exams' | 'principal' | 'records';
export const ROOM_RECT: Record<RoomKey, { x: number; y: number; w: number; h: number; name: string }> = {
  office: { x: 200, y: 530, w: 290, h: 270, name: 'Front office' },
  accounts: { x: 490, y: 530, w: 280, h: 270, name: 'Accounts window' },
  classroom: { x: 200, y: 262, w: 420, h: 250, name: 'Class 5-B' },
  staff: { x: 770, y: 530, w: 320, h: 270, name: 'Staff room' },
  exams: { x: 620, y: 262, w: 390, h: 250, name: 'Exam hall' },
  principal: { x: 1010, y: 262, w: 360, h: 250, name: "Principal's office" },
  records: { x: 1090, y: 530, w: 280, h: 270, name: 'Record room' },
};

/* ------------------------------------------------------------ people */

type Hair = 'short' | 'bun' | 'plait' | 'grey' | 'bald' | 'turban';

function Head({ skin, hair, cy, flip = false }: { skin: string; hair: Hair; cy: number; flip?: boolean }) {
  return (
    <g>
      {hair === 'plait' ? <path d={`M${flip ? 7 : -7} ${cy + 2}c${flip ? 5 : -5} 7 ${flip ? 3 : -3} 16 ${flip ? 1 : -1} 22`} stroke={v('hair')} strokeWidth="4" fill="none" strokeLinecap="round" /> : null}
      {hair === 'bun' ? <circle cx={flip ? 8 : -8} cy={cy - 7} r="4.6" fill={v('hair')} /> : null}
      <rect x="-3" y={cy + 6} width="6" height="7" fill={v(skin)} />
      <circle cy={cy} r="9" fill={v(skin)} />
      {hair === 'bald' ? null : hair === 'turban' ? (
        <path d={`M-9.5 ${cy - 1}C-11 ${cy - 13} 11 ${cy - 13} 9.5 ${cy - 1}C4 ${cy - 6} -4 ${cy - 6} -9.5 ${cy - 1}Z`} fill={v('saffron')} />
      ) : (
        <path d={`M-9.4 ${cy + 1}C-11 ${cy - 12} 11 ${cy - 12} 9.4 ${cy + 1}C7 ${cy - 4} 3 ${cy - 6} -3 ${cy - 6}C-6 ${cy - 5} -8 ${cy - 3} -9.4 ${cy + 1}Z`} fill={hair === 'grey' ? v('grey') : v('hair')} />
      )}
      <circle cx="-3.2" cy={cy + 1} r="1" fill={v('hair')} />
      <circle cx="3.2" cy={cy + 1} r="1" fill={v('hair')} />
    </g>
  );
}

/** A standing person, feet at the origin. */
function Stand({ x, y, s = 1, flip = false, skin = 'skin-1', hair = 'short', top = 'shirt', legs = 'navy', sari, arm }: { x: number; y: number; s?: number; flip?: boolean; skin?: string; hair?: Hair; top?: string; legs?: string; sari?: string; arm?: 'up' | 'file' | 'phone' }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <ellipse cy="1" rx="17" ry="3.4" fill="black" opacity=".14" />
      {sari ? (
        <>
          <path d="M-12 -44C-15 -24 -16 -8 -17 0H17C16 -8 15 -24 12 -44Z" fill={v(sari)} />
          <path d="M-17 -5H17V0H-17Z" fill={v('sun')} />
          <rect x="-11" y="-68" width="22" height="26" rx="6" fill={v(sari)} />
          <path d="M-11 -66C-2 -56 6 -46 12 -40L12 -30C3 -40 -6 -50 -11 -56Z" fill={v('sun')} opacity=".7" />
        </>
      ) : (
        <>
          <rect x="-9" y="-38" width="7.5" height="37" rx="2" fill={v(legs)} />
          <rect x="1.5" y="-38" width="7.5" height="37" rx="2" fill={v(legs)} />
          <rect x="-11" y="-3" width="10" height="4" rx="2" fill={v('hair')} />
          <rect x="1" y="-3" width="10" height="4" rx="2" fill={v('hair')} />
          <rect x="-11" y="-68" width="22" height="33" rx="6" fill={v(top)} />
        </>
      )}
      {arm === 'up' ? (
        <path d="M9 -62L24 -78" stroke={v(skin)} strokeWidth="5.4" strokeLinecap="round" />
      ) : arm === 'file' ? (
        <>
          <path d="M9 -62L18 -48" stroke={v(skin)} strokeWidth="5.4" strokeLinecap="round" />
          <rect x="14" y="-58" width="15" height="19" rx="1.5" fill={v('ochre')} transform="rotate(-8 20 -48)" />
        </>
      ) : arm === 'phone' ? (
        <>
          <path d="M9 -62L18 -60" stroke={v(skin)} strokeWidth="5.4" strokeLinecap="round" />
          <rect x="16" y="-70" width="7" height="13" rx="1.6" fill={v('flag-navy')} />
        </>
      ) : (
        <path d="M9.5 -62L13 -38" stroke={v(skin)} strokeWidth="5.2" strokeLinecap="round" />
      )}
      <path d="M-9.5 -62L-13 -38" stroke={v(skin)} strokeWidth="5.2" strokeLinecap="round" />
      <Head skin={skin} hair={hair} cy={-80} />
    </g>
  );
}

/** A seated person seen from the waist up: the desk in front hides the rest. */
function Bust({ x, y, s = 1, flip = false, skin = 'skin-1', hair = 'short', top = 'shirt', down = false }: { x: number; y: number; s?: number; flip?: boolean; skin?: string; hair?: Hair; top?: string; down?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>
      <rect x="-11" y="-34" width="22" height="36" rx="6" fill={v(top)} />
      <path d="M9.5 -28L15 -4" stroke={v(skin)} strokeWidth="5" strokeLinecap="round" />
      <path d="M-9.5 -28L-15 -4" stroke={v(skin)} strokeWidth="5" strokeLinecap="round" />
      <g transform={down ? 'translate(1 3)' : undefined}>
        <Head skin={skin} hair={hair} cy={-46} />
      </g>
    </g>
  );
}

/* ------------------------------------------------------------ furniture */

function Fan({ x, y, drop = 22, spin = true }: { x: number; y: number; drop?: number; spin?: boolean }) {
  return (
    <g>
      <rect x={x - 1.2} y={y} width="2.4" height={drop} fill={v('steel-dark')} />
      <ellipse cx={x} cy={y + drop + 2} rx="6" ry="3.2" fill={v('steel-dark')} />
      <motion.g style={{ transformBox: 'fill-box', transformOrigin: 'center' }} animate={spin ? { scaleX: [1, 0.35, -1, -0.35, 1] } : undefined} transition={{ duration: 0.9, ease: 'linear', repeat: Infinity }}>
        <path d={`M${x - 34} ${y + drop + 1}Q${x} ${y + drop - 1} ${x + 34} ${y + drop + 1}L${x + 34} ${y + drop + 5}Q${x} ${y + drop + 8} ${x - 34} ${y + drop + 5}Z`} fill={v('steel')} stroke={v('steel-dark')} strokeWidth=".6" />
      </motion.g>
    </g>
  );
}

function Tube({ x, y, w = 62 }: { x: number; y: number; w?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height="4.5" rx="2.2" fill="white" stroke={v('steel')} strokeWidth=".8" />
      <rect x={x + 3} y={y + 5} width={w - 6} height="1" fill={v('sun')} opacity=".45" />
    </g>
  );
}

function Almirah({ x, y, w = 50, h = 112 }: { x: number; y: number; w?: number; h?: number }) {
  return (
    <g>
      <rect x={x} y={y - h} width={w} height={h} rx="2" fill={v('steel')} stroke={v('steel-dark')} strokeWidth="1" />
      <rect x={x + 3} y={y - h + 4} width={w / 2 - 4} height={h - 9} fill="white" opacity=".24" />
      <rect x={x + w / 2 + 1} y={y - h + 4} width={w / 2 - 4} height={h - 9} fill="white" opacity=".14" />
      <path d={`M${x + w / 2} ${y - h + 2}V${y - 2}`} stroke={v('steel-dark')} />
      <rect x={x + w / 2 - 5} y={y - h / 2 - 8} width="3" height="14" rx="1" fill={v('steel-dark')} />
      <rect x={x + w / 2 + 2} y={y - h / 2 - 8} width="3" height="14" rx="1" fill={v('steel-dark')} />
      <rect x={x + 2} y={y - 3} width={w - 4} height="4" fill={v('steel-dark')} />
    </g>
  );
}

/** A window with an iron grille and the neem outside it. */
function Win({ x, y, w = 58, h = 76 }: { x: number; y: number; w?: number; h?: number }) {
  const bars = Math.floor(w / 13);
  return (
    <g>
      <rect x={x - 4} y={y - 4} width={w + 8} height={h + 8} rx="2" fill={v('wood')} />
      <rect x={x} y={y} width={w} height={h} fill={v('sky')} />
      <path d={`M${x} ${y + h}V${y + h * 0.62}C${x + w * 0.12} ${y + h * 0.4} ${x + w * 0.38} ${y + h * 0.38} ${x + w * 0.5} ${y + h * 0.6}C${x + w * 0.62} ${y + h * 0.42} ${x + w * 0.88} ${y + h * 0.36} ${x + w} ${y + h * 0.56}V${y + h}Z`} fill={v('neem-light')} />
      <path d={`M${x} ${y + h}V${y + h * 0.86}C${x + w * 0.2} ${y + h * 0.66} ${x + w * 0.44} ${y + h * 0.76} ${x + w * 0.6} ${y + h * 0.72}C${x + w * 0.76} ${y + h * 0.62} ${x + w * 0.92} ${y + h * 0.68} ${x + w} ${y + h * 0.78}V${y + h}Z`} fill={v('neem')} />
      {Array.from({ length: bars }, (_, i) => (
        <rect key={i} x={x + ((i + 1) * w) / (bars + 1) - 0.8} y={y} width="1.6" height={h} fill={v('wood-dark')} />
      ))}
      <rect x={x} y={y + h * 0.48} width={w} height="2" fill={v('wood-dark')} />
      <rect x={x - 7} y={y + h + 3} width={w + 14} height="4" rx="1" fill={v('wood-dark')} />
    </g>
  );
}

function WallClock({ x, y, r = 12 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill="white" stroke={v('wood-dark')} strokeWidth="2" />
      <path d={`M${x} ${y}V${y - r * 0.68}M${x} ${y}L${x + r * 0.5} ${y + r * 0.2}`} stroke={v('hair')} strokeWidth="1.5" strokeLinecap="round" />
    </g>
  );
}

function Calendar({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect x={x} y={y} width="24" height="30" fill="white" stroke={v('steel-dark')} strokeWidth=".6" />
      <rect x={x} y={y} width="24" height="9" fill={v('sari-1')} />
      {[0, 1, 2].map((r) => (
        <path key={r} d={`M${x + 3} ${y + 14 + r * 5}h18`} stroke={v('hair')} strokeDasharray="2 2" strokeWidth="1.4" />
      ))}
    </g>
  );
}

function Plant({ x, y, s = 1 }: { x: number; y: number; s?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <path d="M-1 -18C-14 -24 -18 -38 -14 -46C-4 -40 0 -30 0 -18C0 -32 6 -46 14 -50C18 -36 12 -24 1 -18Z" fill={v('neem')} />
      <path d="M0 -18C-4 -30 -2 -44 2 -54C8 -44 6 -28 0 -18Z" fill={v('neem-light')} />
      <path d="M-11 -18H11L8 0H-8Z" fill={v('terra')} />
      <rect x="-13" y="-20" width="26" height="4" rx="1" fill={v('terra-dark')} />
    </g>
  );
}

function Plate({ x, y, text, w }: { x: number; y: number; text: string; w?: number }) {
  const width = w ?? text.length * 7.6 + 18;
  return (
    <g>
      <rect x={x - width / 2} y={y - 12} width={width} height="20" rx="3" fill={v('flag-navy')} />
      <text x={x} y={y + 2.4} textAnchor="middle" fontSize="11.5" fontWeight="700" letterSpacing=".6" fill="white" style={{ fontFamily: 'var(--font-sans)' }}>
        {text}
      </text>
    </g>
  );
}

/* ------------------------------------------------------------ the room box */

function Box({ k, wall, label, children, dado = true }: { k: RoomKey; wall: string; label?: string; children: ReactNode; dado?: boolean }) {
  const { x, y, w, h, name } = ROOM_RECT[k];
  const d = 20; // depth of the side walls, drawn in perspective
  const ceil = 14;
  const floor = 36;
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill={v(wall)} />
      {/* ceiling */}
      <path d={`M${x} ${y}H${x + w}L${x + w - d} ${y + ceil}H${x + d}Z`} fill="white" opacity=".62" />
      {/* side walls, a shade down */}
      <path d={`M${x} ${y}L${x + d} ${y + ceil}V${y + h - floor}L${x} ${y + h}Z`} fill="black" opacity=".07" />
      <path d={`M${x + w} ${y}L${x + w - d} ${y + ceil}V${y + h - floor}L${x + w} ${y + h}Z`} fill="black" opacity=".12" />
      {dado ? <rect x={x + d} y={y + h - floor - 46} width={w - d * 2} height="46" fill={v('dado')} opacity=".3" /> : null}
      {dado ? <rect x={x + d} y={y + h - floor - 47} width={w - d * 2} height="1.6" fill={v('dado')} /> : null}
      {/* the red oxide floor */}
      <path d={`M${x + d} ${y + h - floor}H${x + w - d}L${x + w} ${y + h}H${x}Z`} fill={v('oxide')} />
      <path d={`M${x + d} ${y + h - floor}H${x + w - d}L${x + w - 7} ${y + h - floor + 12}H${x + 7}Z`} fill="white" opacity=".09" />
      {children}
      <Plate x={x + w / 2} y={y + 28} text={label ?? name} />
    </g>
  );
}

/* ------------------------------------------------------------ the rooms */

export function OfficeRoom() {
  return (
    <Box k="office" wall="wall-warm" label="FRONT OFFICE">
      <Win x={330} y={578} w={56} h={68} />
      <Calendar x={242} y={590} />
      <WallClock x={286} y={596} />
      <rect x={400} y={574} width="62" height="84" fill="white" stroke={v('terra')} strokeWidth="2" />
      <rect x={400} y={574} width="62" height="19" fill={v('terra')} />
      <text x={431} y={587} textAnchor="middle" fontSize="9.5" fontWeight="800" fill="white" style={{ fontFamily: 'var(--font-sans)' }}>ADMISSIONS</text>
      <text x={431} y={609} textAnchor="middle" fontSize="16" fontWeight="800" fill={v('terra')} style={{ fontFamily: 'var(--font-display)' }}>OPEN</text>
      <path d="M408 622h46M408 632h46M408 642h30" stroke={v('hair')} strokeOpacity=".4" strokeWidth="2" />
      <Fan x={268} y={544} spin={false} />
      <Almirah x={226} y={764} w={38} h={92} />
      {/* The clerk, behind the counter. */}
      <Bust x={316} y={722} skin="skin-3" hair="bun" top="sari-3" />
      <rect x={342} y={684} width="30" height="22" rx="1.5" fill={v('flag-navy')} />
      <rect x={344.5} y={686.5} width="25" height="17" fill={v('wall-sky')} />
      <rect x={354} y={706} width="6" height="8" fill={v('steel-dark')} />
      {/* The counter. */}
      <rect x={270} y={716} width="130" height="48" rx="2" fill={v('wood')} />
      <rect x={264} y={712} width="142" height="7" rx="1.5" fill={v('wood-dark')} />
      {[0, 1, 2].map((i) => (
        <rect key={i} x={277 + i * 41} y={724} width="34" height="34" rx="1" fill={v('wood-dark')} opacity=".22" />
      ))}
      <rect x={282} y={706} width="32" height="6" fill="white" />
      <rect x={285} y={702} width="26" height="5" fill={v('ochre')} />
      {/* A parent and a child, asking. */}
      <Stand x={426} y={778} flip skin="skin-2" hair="short" top="sari-2" legs="wood-dark" arm="file" />
      <Stand x={455} y={782} s={0.66} flip skin="skin-1" hair="plait" top="shirt" legs="navy" />
    </Box>
  );
}

export function AccountsRoom() {
  return (
    <Box k="accounts" wall="wall" label="ACCOUNTS">
      {/* The shelf of files. */}
      <rect x={516} y={584} width="94" height="4" fill={v('wood-dark')} />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <rect key={i} x={520 + i * 11} y={560} width="9.5" height="24" rx="1" fill={i % 3 === 0 ? v('terra') : i % 3 === 1 ? v('ochre') : v('dado')} />
      ))}
      <rect x={516} y={628} width="94" height="4" fill={v('wood-dark')} />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <rect key={i} x={522 + i * 12} y={606} width="10" height="22" rx="1" fill={i % 2 ? v('steel-dark') : v('safe')} />
      ))}
      <Calendar x={628} y={570} />
      <Fan x={688} y={544} />
      {/* The green safe. */}
      <rect x={696} y={666} width="46" height="72" rx="3" fill={v('safe')} />
      <rect x={700} y={670} width="38" height="60" rx="2" fill="none" stroke="white" strokeOpacity=".36" />
      <circle cx={719} cy={696} r="7" fill={v('brass')} />
      <path d="M719 691v10M714 696h10" stroke={v('hair')} strokeWidth="1.3" />
      {/* The accountant, through the window. */}
      {/* The counter with its grille. */}
      <rect x={520} y={688} width="170" height="76" rx="2" fill={v('wood')} />
      <rect x={514} y={684} width="182" height="7" rx="1.5" fill={v('wood-dark')} />
      <rect x={514} y={634} width="182" height="6" fill={v('wood-dark')} />
      {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
        <rect key={i} x={520 + i * 17} y={640} width="1.8" height="44" fill={v('brass')} />
      ))}
      <path d="M575 684V662a30 22 0 0 1 60 0V684Z" fill={v('wall')} stroke={v('brass')} strokeWidth="2" />
      <Bust x={606} y={684} s={0.92} skin="skin-1" hair="grey" top="shirt" down />
      <rect x={585} y={676} width="40" height="8" rx="1" fill="white" />
      <path d="M605 676v8" stroke={v('hair')} strokeOpacity=".4" />
      <rect x={530} y={700} width="150" height="22" rx="1" fill={v('wood-dark')} opacity=".25" />
      <text x={605} y={716} textAnchor="middle" fontSize="13" fontWeight="800" letterSpacing="2" fill="white" style={{ fontFamily: 'var(--font-display)' }}>FEES</text>
      {/* The queue. */}
      <Stand x={648} y={786} flip skin="skin-2" hair="turban" top="wall-sky" legs="wood-dark" arm="file" />
      <Stand x={694} y={786} flip skin="skin-3" hair="plait" sari="sari-1" />
      <Stand x={738} y={788} flip s={0.98} skin="skin-1" hair="short" top="ochre" legs="navy" arm="phone" />
    </Box>
  );
}

function Kid({ x, y, skin, hair, down }: { x: number; y: number; skin: string; hair: Hair; down?: boolean }) {
  return <Bust x={x} y={y} s={0.74} skin={skin} hair={hair} top="shirt" down={down} />;
}

function Bench({ x, y, w = 94 }: { x: number; y: number; w?: number }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height="6" rx="1" fill={v('wood')} />
      <rect x={x} y={y + 6} width={w} height="10" fill={v('wood-dark')} opacity=".85" />
      <rect x={x + 5} y={y + 16} width="4" height="15" fill={v('wood-dark')} />
      <rect x={x + w - 9} y={y + 16} width="4" height="15" fill={v('wood-dark')} />
    </g>
  );
}

export function ClassroomRoom({ online = false }: { online?: boolean }) {
  return (
    <Box k="classroom" wall="wall-sky" label="CLASS 5-B">
      {/* The board. */}
      <rect x={232} y={306} width="208" height="92" rx="2" fill={v('wood')} />
      <rect x={237} y={311} width="198" height="82" fill={v('board')} />
      <g fill="none" stroke="white" strokeWidth="1.6" strokeLinecap="round" opacity=".92">
        <circle cx={330} cy={346} r="20" />
        <path d="M330 326v40M310 346h40" />
      </g>
      <path d="M330 346V326a20 20 0 0 1 20 20z" fill={v('sun')} />
      <path d="M330 346h20a20 20 0 0 1-20 20z" fill={v('sun')} />
      <text x={248} y={336} fontSize="17" fill="white" style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>Fractions</text>
      <text x={248} y={362} fontSize="15" fill="white" opacity=".85" style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>4 Nov</text>
      <text x={364} y={340} fontSize="19" fill="white" style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>2/4 = 1/2</text>
      <path d="M366 356h56M366 368h38" stroke="white" strokeOpacity=".55" strokeWidth="1.5" strokeDasharray="4 3" />
      <rect x={278} y={393} width="30" height="4" fill={v('wood-dark')} />
      <rect x={282} y={390} width="8" height="3" fill="white" />
      <Win x={466} y={312} w={50} h={66} />
      <Win x={538} y={312} w={50} h={66} />
      <Fan x={330} y={276} spin />
      <Fan x={500} y={276} drop={20} />
      {/* The teacher, with the phone that has no signal. */}
      <Stand x={252} y={496} skin="skin-3" hair="bun" sari="sari-1" arm="phone" />
      <g>
        <path d="M286 402h70a8 8 0 0 1 8 8v18a8 8 0 0 1-8 8h-58l-14 9l3-9h-1a8 8 0 0 1-8-8v-18a8 8 0 0 1 8-8Z" fill="white" stroke={v('flag-navy')} strokeWidth="1.5" />
        <g transform="translate(287 429)" fill={online ? v('flag-green') : v('grey')}>
          <rect x="0" y="-5" width="3.4" height="5" />
          <rect x="5.4" y="-9" width="3.4" height="9" />
          <rect x="10.8" y="-13" width="3.4" height="13" />
          <rect x="16.2" y="-17" width="3.4" height="17" />
        </g>
        {online ? null : <path d="M284 409l25 23" stroke={v('sari-1')} strokeWidth="2.4" strokeLinecap="round" />}
        <text x={313} y={424} fontSize="11" fontWeight="800" fill={online ? v('flag-green') : v('sari-1')} style={{ fontFamily: 'var(--font-sans)' }}>{online ? 'BACK' : 'NONE'}</text>
      </g>
      {/* The class, row on row. */}
      {[
        [314, 'skin-1', 'short', 348, 'skin-3', 'plait'],
        [424, 'skin-2', 'plait', 458, 'skin-1', 'short'],
        [534, 'skin-3', 'short', 568, 'skin-2', 'bun'],
      ].map(([a, s1, h1, b, s2, h2]) => (
        <g key={a as number}>
          <Kid x={a as number} y={468} skin={s1 as string} hair={h1 as Hair} />
          <Kid x={b as number} y={468} skin={s2 as string} hair={h2 as Hair} />
          <Bench x={(a as number) - 22} y={464} w={80} />
        </g>
      ))}
    </Box>
  );
}

function Tile({ x, y, w = 1, c = 'wall-sky' }: { x: number; y: number; w?: number; c?: string }) {
  return <rect x={x} y={y} width={w * 15 - 1.5} height="9.5" rx=".8" fill={v(c)} />;
}

export function StaffRoom() {
  return (
    <Box k="staff" wall="wall-mint" label="STAFF ROOM">
      {/* The timetable on the wall. */}
      <rect x={798} y={566} width="132" height="86" fill="white" stroke={v('wood-dark')} strokeWidth="2" />
      {[0, 1, 2, 3, 4, 5, 6].map((r) =>
        [0, 1, 2, 3, 4, 5, 6, 7].map((c) => (
          <Tile key={`${r}-${c}`} x={802 + c * 15.6} y={570 + r * 11.2} c={['wall-sky', 'ochre', 'wall-mint', 'terra', 'wall-warm', 'dado'][(r * 3 + c * 5) % 6]} />
        )),
      )}
      {/* Pigeonholes. */}
      <rect x={1002} y={574} width="58" height="58" fill={v('wood')} />
      {[0, 1, 2, 3].map((r) =>
        [0, 1, 2, 3].map((c) => <rect key={`${r}-${c}`} x={1005 + c * 13.4} y={577 + r * 13.4} width="12" height="12" fill={v('wood-dark')} />),
      )}
      <rect x={1020} y={592} width="10" height="9" fill="white" />
      <rect x={1046} y={606} width="10" height="9" fill={v('sun')} />
      <WallClock x={960} y={598} r={13} />
      <Fan x={1040} y={544} />
      {/* Water, tea, and the matka. */}
      <path d="M1048 694c-11 0-16 10-16 20 0 13 7 20 16 20s16-7 16-20c0-10-5-20-16-20Z" fill={v('terra')} />
      <rect x={1042} y={689} width="12" height="5" rx="1" fill={v('terra-dark')} />
      <rect x={1030} y={734} width="36" height="30" fill={v('wood-dark')} />
      {/* The teachers round the table. */}
      <Bust x={826} y={714} skin="skin-1" hair="grey" top="wall-sky" down />
      <Bust x={872} y={712} skin="skin-3" hair="plait" top="sari-2" />
      <Bust x={924} y={714} skin="skin-2" hair="short" top="ochre" down />
      <Bust x={976} y={712} skin="skin-1" hair="bun" top="sari-1" />
      <rect x={802} y={712} width="212" height="8" rx="1.5" fill={v('wood')} />
      <rect x={808} y={720} width="200" height="10" fill={v('wood-dark')} />
      <rect x={816} y={730} width="6" height="38" fill={v('wood-dark')} />
      <rect x={994} y={730} width="6" height="38" fill={v('wood-dark')} />
      {/* Stacks of notebooks, tea. */}
      <rect x={840} y={700} width="26" height="4" fill={v('dado')} />
      <rect x={841} y={704} width="24" height="4" fill={v('terra')} />
      <rect x={840} y={708} width="26" height="4" fill={v('ochre')} />
      <path d="M898 702h9l-1 10h-7zM948 702h9l-1 10h-7z" fill="white" />
      <rect x={964} y={707} width="20" height="5" fill={v('wall-sky')} />
      <Plant x={1072} y={784} s={0.8} />
    </Box>
  );
}

export function ExamRoom() {
  const desks = [
    [688, 408], [760, 408], [832, 408], [904, 408],
    [650, 472], [730, 472], [810, 472], [890, 472], [962, 472],
  ];
  return (
    <Box k="exams" wall="wall" label="EXAM HALL">
      <rect x={656} y={306} width="176" height="66" rx="2" fill={v('wood')} />
      <rect x={660} y={310} width="168" height="58" fill={v('board')} />
      <text x={744} y={332} textAnchor="middle" fontSize="15" fill="white" style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>Unit test 2, Science</text>
      <text x={744} y={354} textAnchor="middle" fontSize="12" fill="white" opacity=".85" style={{ fontFamily: 'var(--font-serif)', fontStyle: 'italic' }}>Time: 1 hr 30 min. No talking.</text>
      <WallClock x={880} y={332} r={22} />
      <Win x={926} y={310} w={48} h={58} />
      <Fan x={905} y={276} />
      <Tube x={672} y={282} w={48} />
      {desks.map(([x, y], i) => (
        <g key={i}>
          <Bust x={x!} y={y! - 2} s={i < 4 ? 0.58 : 0.72} skin={['skin-1', 'skin-2', 'skin-3'][i % 3]} hair={(['short', 'plait', 'bun', 'short'] as Hair[])[i % 4]} top="shirt" down />
          <rect x={x! - (i < 4 ? 16 : 20)} y={y!} width={i < 4 ? 32 : 40} height="4.5" rx="1" fill={v('wood')} />
          <rect x={x! - (i < 4 ? 8 : 10)} y={y! - 2.4} width={i < 4 ? 16 : 20} height="2.6" fill="white" />
          <rect x={x! - (i < 4 ? 13 : 16)} y={y! + 4} width="2.6" height={i < 4 ? 14 : 22} fill={v('wood-dark')} />
          <rect x={x! + (i < 4 ? 10 : 13)} y={y! + 4} width="2.6" height={i < 4 ? 14 : 22} fill={v('wood-dark')} />
        </g>
      ))}
      {/* The invigilator, with the answer sheets. */}
      <Stand x={968} y={500} flip s={0.98} skin="skin-2" hair="grey" top="wall-warm" legs="flag-navy" arm="file" />
    </Box>
  );
}

export function PrincipalRoom() {
  return (
    <Box k="principal" wall="wall-rose" label="PRINCIPAL">
      {/* The honours board. */}
      <rect x={1040} y={306} width="84" height="92" fill={v('wood-dark')} />
      <rect x={1044} y={310} width="76" height="84" fill={v('wood')} />
      <text x={1082} y={323} textAnchor="middle" fontSize="8.5" fontWeight="800" fill={v('sun')} style={{ fontFamily: 'var(--font-sans)' }}>HONOURS</text>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path key={i} d={`M1050 ${332 + i * 8.6}h${58 - (i % 3) * 8}`} stroke={v('sun')} strokeWidth="1.4" opacity=".8" />
      ))}
      <Win x={1254} y={310} w={72} h={68} />
      <Tube x={1060} y={282} w={46} />
      {/* The glass cabinet of trophies. */}
      <rect x={1140} y={320} width="92" height="118" fill={v('wood-dark')} />
      <rect x={1144} y={324} width="84" height="110" fill={v('wall-sky')} opacity=".78" />
      {[357, 395, 432].map((y) => (
        <rect key={y} x={1144} y={y} width="84" height="3" fill={v('wood-dark')} />
      ))}
      {[[1160, 357], [1186, 357], [1212, 357], [1168, 395], [1200, 395], [1158, 432], [1196, 432]].map(([x, y], i) => (
        <path key={i} transform={`translate(${x} ${y})`} d="M-7 -22h14c0 8-3 12-5.5 13v5h3v4h-9v-4h3v-5C-4 -10 -7 -14 -7 -22Z" fill={i % 3 === 0 ? v('sun') : v('brass')} />
      ))}
      <Fan x={1265} y={276} drop={18} />
      {/* The desk, and who sits at it. */}
      <Bust x={1190} y={460} s={1.12} skin="skin-3" hair="grey" top="sari-2" />
      <rect x={1098} y={456} width="196" height="9" rx="1.5" fill={v('wood-dark')} />
      <rect x={1106} y={465} width="180" height="30" fill={v('wood')} />
      <rect x={1112} y={470} width="46" height="20" rx="1" fill={v('wood-dark')} opacity=".2" />
      <rect x={1236} y={470} width="44" height="20" rx="1" fill={v('wood-dark')} opacity=".2" />
      {/* On the desk: one proposal, waiting. */}
      <rect x={1118} y={448} width="48" height="8" rx=".8" fill={v('ochre')} />
      <rect x={1122} y={442} width="40" height="6" rx=".8" fill={v('terra')} />
      <rect x={1212} y={450} width="38" height="6" fill="white" />
      <rect x={1214} y={447.4} width="12" height="3" fill={v('dado')} />
      <circle cx={1268} cy={447} r="9" fill="var(--ais-color-accent-lime)" stroke={v('flag-navy')} strokeWidth="1.5" />
      <text x={1268} y={451} textAnchor="middle" fontSize="9" fontWeight="800" fill={v('flag-navy')} style={{ fontFamily: 'var(--font-mono)' }}>AI</text>
      {/* A small flag on the desk. */}
      <rect x={1292} y={428} width="1.6" height="28" fill={v('steel-dark')} />
      <rect x={1293.6} y={428} width="14" height="3.4" fill={v('saffron')} />
      <rect x={1293.6} y={431.4} width="14" height="3.4" fill="white" />
      <rect x={1293.6} y={434.8} width="14" height="3.4" fill={v('flag-green')} />
      {/* Chairs for visitors, seen from behind. */}
      <rect x={1134} y={470} width="30" height="26" rx="4" fill={v('terra')} />
      <rect x={1228} y={470} width="30" height="26" rx="4" fill={v('terra')} />
      <Plant x={1344} y={492} s={0.74} />
    </Box>
  );
}

const SPINES = ['terra', 'dado', 'ochre', 'safe', 'wood-dark', 'sari-2', 'steel-dark'];

export function RecordsRoom() {
  return (
    <Box k="records" wall="wall-warm" label="RECORD ROOM" dado={false}>
      {/* Steel racks, floor to ceiling, of registers. */}
      {[0, 1].map((rack) => (
        <g key={rack} transform={`translate(${1116 + rack * 138} 0)`}>
          <rect x="0" y="562" width="108" height="204" fill={v('steel-dark')} />
          {[0, 1, 2, 3].map((shelf) => (
            <g key={shelf}>
              <rect x="4" y={566 + shelf * 50} width="100" height="46" fill={v('wall')} />
              {Array.from({ length: 11 }, (_, i) => {
                const h = 30 + ((i * 7 + shelf * 5) % 12);
                return <rect key={i} x={7 + i * 8.6} y={612 + shelf * 50 - h} width="7.6" height={h} rx=".8" fill={v(SPINES[(i + shelf * 2 + rack) % SPINES.length]!)} />;
              })}
              <rect x="2" y={612 + shelf * 50} width="104" height="4" fill={v('steel-dark')} />
            </g>
          ))}
        </g>
      ))}
      {/* The clerk and the great register. */}
      <Bust x={1236} y={728} skin="skin-2" hair="grey" top="wall-sky" down />
      <rect x={1176} y={726} width="120" height="7" rx="1" fill={v('wood-dark')} />
      <rect x={1184} y={733} width="6" height="38" fill={v('wood-dark')} />
      <rect x={1282} y={733} width="6" height="38" fill={v('wood-dark')} />
      <path d="M1198 714c12-4 26-4 38 2c12-6 26-6 38-2v12h-76Z" fill="white" stroke={v('wood-dark')} />
      <path d="M1236 716v10" stroke={v('wood-dark')} />
      <path d="M1204 719h26M1204 722h20M1242 719h26M1242 722h18" stroke={v('rule-red')} strokeWidth=".9" />
    </Box>
  );
}

/* ------------------------------------------------------------ outside */

const FLAG_A = 'M0 0C20 -6 40 6 66 0V14C40 20 20 8 0 14Z';
const FLAG_B = 'M0 0C20 6 40 -6 66 2V16C40 8 20 20 0 14Z';
const FLAG_A2 = 'M0 14C20 8 40 20 66 14V28C40 34 20 22 0 28Z';
const FLAG_B2 = 'M0 14C20 20 40 8 66 16V30C40 22 20 34 0 28Z';
const FLAG_A3 = 'M0 28C20 22 40 34 66 28V42C40 48 20 36 0 42Z';
const FLAG_B3 = 'M0 28C20 34 40 22 66 30V44C40 36 20 48 0 42Z';

function Flag({ x, y }: { x: number; y: number }) {
  const t = { duration: 1.6, ease: 'easeInOut' as const, repeat: Infinity, repeatType: 'mirror' as const };
  const still = useReducedMotion();
  return (
    <g>
      <rect x={x - 2} y={y} width="4" height={820 - y} rx="1.5" fill={v('steel')} />
      <circle cx={x} cy={y - 3} r="4.5" fill={v('brass')} />
      <path d={`M${x - 26} 820h52l5 12h-62zM${x - 18} 808h36l6 12h-48z`} fill={v('wall')} stroke={v('earth-dark')} />
      <g transform={`translate(${x + 2} ${y + 4})`}>
        <motion.path initial={{ d: FLAG_A }} animate={still ? undefined : { d: [FLAG_A, FLAG_B] }} transition={t} fill={v('saffron')} />
        <motion.path initial={{ d: FLAG_A2 }} animate={still ? undefined : { d: [FLAG_A2, FLAG_B2] }} transition={t} fill="white" />
        <motion.path initial={{ d: FLAG_A3 }} animate={still ? undefined : { d: [FLAG_A3, FLAG_B3] }} transition={t} fill={v('flag-green')} />
        <circle cx="33" cy="21" r="5" fill="none" stroke={v('flag-navy')} strokeWidth="1.3" />
        <circle cx="33" cy="21" r="1" fill={v('flag-navy')} />
      </g>
    </g>
  );
}

function Neem({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="0" cy="8" rx="80" ry="16" fill={v('wall')} />
      <ellipse cx="0" cy="2" rx="80" ry="16" fill={v('cut')} stroke={v('earth-dark')} />
      <path d="M-15 0C-11 -60 -20 -110 -44 -150H-22C-12 -128 -4 -116 0 -108C8 -130 18 -148 30 -164H52C26 -128 12 -66 15 0Z" fill={v('wood-dark')} />
      {[
        [-82, -212, 60, 'neem'],
        [-24, -268, 66, 'neem'],
        [46, -258, 62, 'neem'],
        [96, -200, 54, 'neem'],
        [-104, -160, 44, 'neem-dark'],
        [0, -194, 74, 'neem'],
        [72, -152, 42, 'neem-dark'],
        [-52, -148, 44, 'neem-dark'],
        [-60, -250, 36, 'neem-light'],
        [18, -292, 30, 'neem-light'],
        [78, -232, 28, 'neem-light'],
        [-22, -210, 30, 'neem-light'],
        [-110, -198, 22, 'neem-light'],
        [40, -188, 22, 'neem-light'],
      ].map(([cx, cy, r, c], i) => (
        <circle key={i} cx={cx as number} cy={cy as number} r={r as number} fill={v(c as string)} />
      ))}
      {/* Two children on the platform, and the dog that lives here. */}
      <Bust x={-44} y={-6} s={0.72} skin="skin-1" hair="plait" top="shirt" />
      <Bust x={-16} y={-4} s={0.72} skin="skin-2" hair="short" top="shirt" />
      <path d="M36 2c0-8 8-11 16-10 3-5 11-5 12 1 4 3 2 8-2 8H54c-6 3-14 3-18 1Z" fill={v('earth-dark')} />
    </g>
  );
}

function Bell({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <path d={`M${x - 26} ${y + 96}V${y}H${x + 26}V${y + 96}`} fill="none" stroke={v('wood-dark')} strokeWidth="5" />
      <path d={`M${x - 34} ${y}H${x + 34}`} stroke={v('wood-dark')} strokeWidth="6" strokeLinecap="round" />
      <motion.g style={{ transformOrigin: `${x}px ${y}px` }} animate={{ rotate: [-9, 9] }} transition={{ duration: 1.1, ease: 'easeInOut', repeat: Infinity, repeatType: 'mirror' }}>
        <rect x={x - 1} y={y} width="2" height="7" fill={v('hair')} />
        <path d={`M${x} ${y + 6}c10 0 12 8 12 16 0 8 3 11 6 14h-36c3-3 6-6 6-14 0-8 2-16 12-16Z`} fill={v('brass')} stroke={v('wood-dark')} strokeWidth="1" />
        <circle cx={x} cy={y + 38} r="3.5" fill={v('wood-dark')} />
      </motion.g>
    </g>
  );
}

function Assembly() {
  const rows = [
    { y: 868, s: 0.52, from: 330, n: 9, gap: 42 },
    { y: 898, s: 0.6, from: 306, n: 9, gap: 48 },
  ];
  return (
    <g>
      {rows.map((r) =>
        Array.from({ length: r.n }, (_, i) => (
          <Stand key={`${r.y}-${i}`} x={r.from + i * r.gap} y={r.y} s={r.s} skin={['skin-1', 'skin-2', 'skin-3'][(i + r.y) % 3]} hair={(['short', 'plait', 'bun', 'short', 'plait'] as Hair[])[(i * 3 + r.y) % 5]} top="shirt" legs="navy" />
        )),
      )}
      <Stand x={800} y={884} s={0.66} flip skin="skin-3" hair="bun" sari="sari-3" arm="up" />
    </g>
  );
}

function Bus({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cx="66" cy="2" rx="86" ry="6" fill="black" opacity=".12" />
      <path d="M-14 -62c0-5 4-9 9-9h124c10 0 16 5 20 13l14 32c2 4 3 7 3 11v10c0 3-2 5-5 5H-9c-3 0-5-2-5-5z" fill={v('sun')} />
      <rect x="-14" y="-24" width="170" height="6" fill={v('flag-navy')} />
      {[-6, 24, 54, 84].map((wx) => (
        <rect key={wx} x={wx} y="-62" width="25" height="28" rx="2.5" fill={v('wall-sky')} />
      ))}
      <path d="M116 -62h6c6 0 10 3 13 8l9 20h-28z" fill={v('wall-sky')} />
      <circle cx="26" cy="-1" r="11" fill={v('hair')} />
      <circle cx="26" cy="-1" r="4.2" fill={v('grey')} />
      <circle cx="122" cy="-1" r="11" fill={v('hair')} />
      <circle cx="122" cy="-1" r="4.2" fill={v('grey')} />
    </g>
  );
}

function Pilaster({ x, y, h, w = 14, hatch }: { x: number; y: number; h: number; w?: number; hatch: string }) {
  return (
    <g>
      <rect x={x - w / 2} y={y} width={w} height={h} fill={v('cut')} />
      <rect x={x - w / 2} y={y} width={w} height={h} fill={`url(#${hatch})`} />
      <rect x={x - w / 2} y={y} width="1.4" height={h} fill={v('earth-dark')} />
      <rect x={x + w / 2 - 1.4} y={y} width="1.4" height={h} fill={v('earth-dark')} />
    </g>
  );
}

/** The whole sheet: sky, ground, the shell of the building and every room. */
export const SchoolArt = memo(function SchoolArt({ online, prefix = 'sch' }: { online?: boolean; prefix?: string }) {
  const id = (n: string) => `${prefix}-${n}`;
  return (
    <>
      <defs>
        <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={v('sky-top')} />
          <stop offset=".62" stopColor={v('sky')} />
          <stop offset="1" stopColor={v('sky-low')} />
        </linearGradient>
        <pattern id={id('tiles')} width="24" height="17" patternUnits="userSpaceOnUse">
          <rect width="24" height="17" fill={v('terra')} />
          <path d="M0 0a12 12 0 0 0 24 0" fill="none" stroke={v('terra-dark')} strokeWidth="1.5" />
          <path d="M12 0V8" stroke={v('terra-dark')} strokeOpacity=".3" />
        </pattern>
        <pattern id={id('hatch')} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0V7" stroke={v('earth-dark')} strokeOpacity=".5" strokeWidth="1.2" />
        </pattern>
      </defs>

      {/* sky and sun */}
      <rect x="-500" y="-400" width="2600" height="1240" fill={`url(#${id('sky')})`} />
      <circle cx="1490" cy="108" r="66" fill="white" opacity=".24" />
      <circle cx="1490" cy="108" r="44" fill={v('sun')} />
      {[
        [120, 300, 1.2],
        [1460, 360, 0.86],
      ].map(([x, y, s], i) => (
        <g key={i} transform={`translate(${x} ${y}) scale(${s})`} fill="white" opacity=".85">
          <ellipse cx="0" cy="0" rx="62" ry="15" />
          <circle cx="-22" cy="-10" r="17" />
          <circle cx="10" cy="-15" r="22" />
          <circle cx="36" cy="-6" r="13" />
        </g>
      ))}
      <path d="M1296 214q8-8 14 0q6-8 14 0M1344 186q6-6 11 0q5-6 11 0" fill="none" stroke={v('flag-navy')} strokeWidth="2" strokeLinecap="round" />
      {/* far hills and town */}
      <path d="M-500 700C-200 660 0 720 160 690C280 670 420 700 620 672C880 650 1100 700 1260 668C1460 650 1700 700 2100 660V840H-500Z" fill={v('neem-light')} opacity=".34" />

      {/* the ground */}
      <rect x="-500" y="810" width="2600" height="400" fill={v('earth')} />
      <rect x="-500" y="810" width="2600" height="5" fill={v('earth-dark')} />
      <path d="M260 840C460 856 1000 858 1320 838M90 960C460 984 1100 986 1540 958" fill="none" stroke={v('earth-dark')} strokeOpacity=".22" strokeWidth="2" strokeDasharray="20 16" />

      <Flag x={1478} y={210} />
      <Neem x={108} y={812} />

      {/* the roof: tiles and ridge */}
      <path d="M176 240 L232 176 H1338 L1394 240 Z" fill={`url(#${id('tiles')})`} />
      <path d="M232 176H1338" stroke={v('terra-dark')} strokeWidth="6" strokeLinecap="round" />
      <path d="M166 240H1404V252H166Z" fill={v('cut')} />
      <path d="M166 252H1404" stroke={v('earth-dark')} strokeWidth="1.4" />
      {/* the name, on a pediment over the middle */}
      <path d="M620 240V196L785 142L950 196V240Z" fill={v('wall')} stroke={v('earth-dark')} strokeWidth="2" />
      <text x="785" y="218" textAnchor="middle" fontSize="21" fontWeight="800" letterSpacing="3" fill={v('terra-dark')} style={{ fontFamily: 'var(--font-display)' }}>YOUR SCHOOL</text>
      <circle cx="785" cy="176" r="12" fill="white" stroke={v('wood-dark')} strokeWidth="2.4" />
      <path d="M785 176v-8M785 176l5 3" stroke={v('hair')} strokeWidth="1.6" strokeLinecap="round" />

      {/* the rooms */}
      <ClassroomRoom online={online} />
      <ExamRoom />
      <PrincipalRoom />
      <OfficeRoom />
      <AccountsRoom />
      <StaffRoom />
      <RecordsRoom />

      {/* What the saw left: the cut edges of walls and floors. */}
      <rect x="186" y="512" width="1198" height="18" fill={v('cut')} />
      <rect x="186" y="512" width="1198" height="18" fill={`url(#${id('hatch')})`} />
      <path d="M186 512H1384M186 530H1384" stroke={v('earth-dark')} strokeWidth="1.4" />
      <Pilaster x={193} y={252} h={560} hatch={id('hatch')} />
      <Pilaster x={1377} y={252} h={560} hatch={id('hatch')} />
      <Pilaster x={620} y={262} h={250} w={10} hatch={id('hatch')} />
      <Pilaster x={1010} y={262} h={250} w={10} hatch={id('hatch')} />
      <Pilaster x={490} y={530} h={270} w={10} hatch={id('hatch')} />
      <Pilaster x={770} y={530} h={270} w={10} hatch={id('hatch')} />
      <Pilaster x={1090} y={530} h={270} w={10} hatch={id('hatch')} />
      <rect x="172" y="800" width="1226" height="14" fill={v('wall')} stroke={v('earth-dark')} />
      <path d="M160 814H1410L1420 826H150Z" fill={v('cut')} stroke={v('earth-dark')} />

      {/* the courtyard */}
      <Bell x={1426} y={722} />
      {[230, 300, 540, 620, 900, 1000, 1180, 1280].map((x, i) => (
        <Plant key={x} x={x} y={846 + (i % 2) * 3} s={0.62} />
      ))}
      <g transform="translate(980 868)">
        <ellipse rx="44" ry="11" fill="white" />
        <ellipse rx="33" ry="8" fill={v('sari-1')} />
        <ellipse rx="22" ry="5.4" fill={v('sun')} />
        <ellipse rx="10" ry="2.6" fill={v('sari-2')} />
      </g>
      <Assembly />
      <Bus x={1300} y={930} />
    </>
  );
});

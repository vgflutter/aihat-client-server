export const BRAND = {
  ink: "#E8ECF4",
  blue: "#4F8EF7",
  navy: "#2D3245",
  orange: "#FBBF24",
  cyan: "#2DD4BF",
  green: "#00D48A",
  purple: "#A78BFA",
  rose: "#F87171",
  bg: "#0D0F14",
  bgCard: "#13161E",
  bgCard2: "#1A1E2A",
  bgWarm: "#13161E",
  bgCool: "#1A1E2A",
  text: "#E8ECF4",
  textMuted: "#8F99B2",
  textDim: "#66708A",
  line: "#232738",
  lineSoft: "rgba(122, 132, 156, 0.16)",
  lineStrong: "#2D3245",
} as const;

export const APP_BG =
  "radial-gradient(960px 540px at 88% 14%, rgba(79,142,247,0.14), transparent 62%)," +
  "radial-gradient(860px 520px at 12% 8%, rgba(0,212,138,0.08), transparent 60%)," +
  "radial-gradient(1020px 660px at 28% 92%, rgba(167,139,250,0.08), transparent 66%)," +
  "linear-gradient(180deg, #0d0f14 0%, #0f1219 100%)";

export const APP_BG_SOFT =
  "radial-gradient(900px 600px at 20% 10%, rgba(45,212,191,0.18), transparent 60%)," +
  "radial-gradient(800px 520px at 85% 22%, rgba(79,142,247,0.14), transparent 55%)," +
  "radial-gradient(900px 650px at 40% 95%, rgba(251,191,36,0.12), transparent 60%)," +
  APP_BG;

export const SHADOW = {
  soft: "0 2px 8px rgba(0,0,0,.28)",
  card: "0 18px 48px rgba(0,0,0,.34)",
  hover: "0 24px 64px rgba(0,0,0,.38)",
  glow: "0 0 0 1px rgba(45,212,191,.06), 0 18px 44px rgba(0,0,0,.34)",
} as const;



const CARD_BG = {
  plain: "linear-gradient(180deg, #13161e 0%, #151925 100%)",

  glowTeal:
    "radial-gradient(900px 420px at 85% 0%, rgba(45,212,191,0.10), transparent 60%)," +
    "radial-gradient(720px 360px at 15% 0%, rgba(79,142,247,0.08), transparent 62%)," +
    "linear-gradient(180deg, #13161e 0%, #151925 100%)",

  glowWarm:
    "radial-gradient(900px 420px at 85% 0%, rgba(251,191,36,0.08), transparent 60%)," +
    "radial-gradient(900px 520px at 20% 0%, rgba(79,142,247,0.08), transparent 62%)," +
    "linear-gradient(180deg, #13161e 0%, #151925 100%)",

  warm:
    "linear-gradient(180deg, rgba(251,191,36,0.08) 0%, rgba(19,22,30,1) 72%)",
  cool:
    "linear-gradient(180deg, rgba(79,142,247,0.08) 0%, rgba(19,22,30,1) 72%)",
} as const;

type CardTone = keyof typeof CARD_BG;

const PANEL_BG = {
  subtle: "rgba(26, 30, 42, 0.92)",
  teal: "rgba(45, 212, 191, 0.10)",
  warm: "rgba(251, 191, 36, 0.10)",
  chipIdle: "rgba(26, 30, 42, 0.98)",
  chipActive: "rgba(45, 212, 191, 0.14)",
} as const;

export function cardStyle(tone: CardTone = "glowTeal") {
  return {
    borderColor: BRAND.line,
    boxShadow: SHADOW.card,
    background: CARD_BG[tone],
  } as const;
}

export function panelStyle(bg: keyof typeof PANEL_BG = "subtle") {
  return {
    borderColor: BRAND.line,
    boxShadow: SHADOW.soft,
    backgroundColor: PANEL_BG[bg],
  } as const;
}

export const UI_CLS = {
  cardTitle:
    "text-[13.5px] font-bold leading-tight text-[var(--brand-text)]",
  cardSubtitle:
    "mt-1 text-[12px] leading-6 text-[var(--brand-text-muted)]",
  cardLink:
    "inline-flex items-center gap-1 text-[13.5px] font-bold text-[var(--brand-blue)] transition hover:opacity-85",
  cardEyebrow:
    "text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]",
  cardBody:
    "text-[12.5px] leading-6 text-[var(--brand-text-muted)]",
  cardBodyTight:
    "text-[12px] leading-5 text-[var(--brand-text-muted)]",
  contentText:
    "text-[13.5px] leading-6 text-[var(--brand-text-muted)]",
  contentTextLarge:
    "text-[14px] leading-6 text-[var(--brand-text-muted)]",
  contentTextTight:
    "text-[13px] leading-5 text-[var(--brand-text-muted)]",
  cardValue:
    "text-[16px] font-bold tracking-[-0.02em] text-[var(--brand-text)]",
  tableHead:
    "text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]",
  tableCell:
    "text-[12.5px] text-[var(--brand-text-muted)]",
  cardMetricLabel:
    "text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]",
  cardMetricValue:
    "mt-2 text-[20px] font-bold leading-none tracking-[-0.03em]",
  cardMetricNote:
    "mt-1 text-[12px] leading-5 text-[var(--brand-text-muted)]",
  input:
    "w-full rounded-[14px] border bg-[var(--brand-bg-card)] px-4 py-3 text-base text-[var(--brand-text)] placeholder:text-[var(--brand-text-dim)] outline-none transition focus:ring-4 focus:ring-[rgba(45,212,191,0.16)]",
  select:
    "w-full rounded-[14px] border bg-[var(--brand-bg-card)] px-4 py-3 text-base text-[var(--brand-text)] outline-none transition focus:ring-4 focus:ring-[rgba(45,212,191,0.16)]",
  textarea:
    "w-full rounded-[14px] border bg-[var(--brand-bg-card)] px-4 py-3 text-base text-[var(--brand-text)] placeholder:text-[var(--brand-text-dim)] outline-none transition focus:ring-4 focus:ring-[rgba(45,212,191,0.16)]",

  secondaryBtn:
    "inline-flex items-center gap-2 rounded-[8px] border bg-[var(--brand-bg-card2)] px-4 py-2 text-sm font-semibold text-[var(--brand-text-muted)] transition hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
  disabledBtn:
    "inline-flex items-center gap-2 rounded-[8px] border bg-[var(--brand-bg-card)] px-4 py-2 text-sm font-semibold text-[var(--brand-text-dim)] cursor-not-allowed",

  primaryBtn:
    "inline-flex items-center gap-2 rounded-[8px] px-5 py-2.5 text-sm font-bold text-[#071224] transition hover:translate-y-[-1px] disabled:opacity-50",
  advisorBtn:
    "inline-flex items-center justify-center gap-2 rounded-[8px] px-5 py-2.5 text-sm font-semibold text-[#071224] transition hover:translate-y-[-1px] focus:outline-none focus:ring-4 focus:ring-[rgba(45,212,191,0.16)]",

  navShell:
    "border border-[var(--brand-line)] bg-[var(--brand-bg-card)] shadow-[0_18px_48px_rgba(0,0,0,.34)]",
  navItem:
    "rounded-[8px] border px-4 py-2 text-sm font-medium transition whitespace-nowrap",
  navItemActive:
    "bg-[var(--brand-bg-card2)] text-[var(--brand-text)] border-[var(--brand-line-strong)]",
  navItemIdle:
    "bg-transparent text-[var(--brand-text-muted)] border-transparent hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text)]",
  navItemDisabled:
    "bg-[var(--brand-bg-card)] text-[var(--brand-text-dim)] border-transparent cursor-not-allowed",
} as const;

export const PROPOSAL_CLS = {
  shell:
    "min-h-screen bg-[var(--brand-bg)] text-[var(--brand-text)] [font-family:var(--brand-font-sans)]",
  sidebar:
    "fixed inset-y-0 left-0 z-30 hidden w-[228px] border-r border-[var(--brand-line)] bg-[var(--brand-bg-card)] lg:flex lg:flex-col",
  sidebarLogo: "border-b border-[var(--brand-line)] px-[18px] py-[22px]",
  sidebarTagline:
    "mt-1 text-[11px] leading-4 text-[var(--brand-text-dim)]",
  sidebarNav: "flex-1 overflow-y-auto px-[10px] py-[14px]",
  sidebarItem:
    "mb-0.5 flex items-center gap-2.5 rounded-[10px] border px-3 py-2 text-[13.5px] font-medium transition",
  sidebarItemIdle:
    "border-transparent text-[var(--brand-text-muted)] hover:border-[var(--brand-line)] hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text)]",
  sidebarItemActive:
    "border-[var(--brand-line-strong)] bg-[var(--brand-bg-card2)] text-[var(--brand-text)]",
  sidebarFooter: "border-t border-[var(--brand-line)] px-[10px] py-3",
  userCard:
    "flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 transition hover:bg-[var(--brand-bg-card2)]",
  main: "lg:ml-[228px]",
  topbar:
    "sticky top-0 z-20 border-b border-[var(--brand-line)] bg-[rgba(13,15,20,.92)] backdrop-blur-xl",
  topbarInner:
    "flex items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-7",
  pagePad: "px-4 pb-8 pt-6 sm:px-6 lg:px-8",
  card:
    "rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] shadow-[0_2px_8px_rgba(0,0,0,.28)]",
  cardSoft:
    "rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)]",
  tabRow:
    "mb-6 flex w-full gap-0 overflow-x-auto border-b-2 border-[var(--brand-line)] scrollbar-none",
  tab:
    "relative -mb-0.5 flex-1 whitespace-nowrap border-b-[3px] px-5 py-3 text-center text-[15px] font-extrabold transition md:text-[16px]",
  tabIdle:
    "border-b-transparent text-[var(--brand-text-muted)] hover:text-[var(--brand-text)]",
  tabActive:
    "border-b-[var(--brand-green)] text-[var(--brand-text)]",
  subTabRow: "mb-5 flex flex-wrap gap-2.5",
  subTab:
    "inline-flex items-center gap-1 rounded-full border px-5 py-2.5 text-sm font-bold transition",
  subTabIdle:
    "border-[var(--brand-line)] bg-transparent text-[var(--brand-text-muted)] hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
  subTabActive:
    "border-[rgba(79,142,247,.28)] bg-[rgba(79,142,247,.12)] text-[var(--brand-blue)]",
  infoStrip:
    "rounded-[8px] border border-[rgba(79,142,247,.12)] bg-[rgba(79,142,247,.05)] px-4 py-3 text-xs leading-6 text-[var(--brand-text-muted)]",
  warningStrip:
    "rounded-[10px] border border-[rgba(251,191,36,.20)] bg-[rgba(251,191,36,.06)] px-4 py-4 text-[13px] leading-6 text-[var(--brand-text-muted)]",
  outlineBtn:
    "inline-flex items-center justify-center gap-2 rounded-[8px] border border-[var(--brand-line)] bg-transparent px-4 py-2.5 text-sm font-bold text-[var(--brand-text-muted)] transition hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text)]",
  primaryBtn:
    "inline-flex items-center justify-center gap-2 rounded-[8px] border border-transparent bg-[var(--brand-green)] px-4 py-2.5 text-sm font-bold text-[#071224] transition hover:bg-[#00bf7c]",
  dangerBtn:
    "inline-flex items-center justify-center gap-2 rounded-[8px] border px-4 py-2.5 text-sm font-bold transition",
  chip:
    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold",
} as const;

export function fieldStyle() {
  return {
    borderColor: BRAND.line,
    boxShadow: SHADOW.soft,
    backgroundColor: BRAND.bgCard,
    color: BRAND.text,
  } as const;
}

export function primaryBtnStyle() {
  return {
    background: BRAND.green,
    color: "#071224",
    boxShadow: "0 6px 22px rgba(0, 212, 138, 0.18)",
  } as const;
}

type ChipState = "active" | "done" | "idle";

export function chipStyle(state: ChipState) {
  if (state === "active") {
    return {
      borderColor: "rgba(45,212,191,0.20)",
      backgroundColor: PANEL_BG.chipActive,
      color: BRAND.green,
      boxShadow: "none",
    } as const;
  }
  if (state === "done") {
    return {
      borderColor: BRAND.line,
      backgroundColor: PANEL_BG.chipIdle,
      color: BRAND.textMuted,
      boxShadow: "none",
    } as const;
  }
  return {
    borderColor: BRAND.line,
    backgroundColor: PANEL_BG.subtle,
    color: BRAND.textDim,
    boxShadow: "none",
  } as const;
}

export type LandingTone =
  | "blue"
  | "green"
  | "purple"
  | "rose"
  | "amber"
  | "text";

export type LandingIcon =
  | "arrow"
  | "caret"
  | "chart"
  | "check"
  | "clipboard"
  | "compass"
  | "graduation"
  | "globe"
  | "lock"
  | "shield"
  | "sparkle"
  | "target";

export function landingToneColor(tone: LandingTone) {
  if (tone === "blue") return BRAND.blue;
  if (tone === "green") return BRAND.green;
  if (tone === "purple") return BRAND.purple;
  if (tone === "rose") return BRAND.rose;
  if (tone === "amber") return BRAND.orange;
  return BRAND.text;
}

export function landingLineStyle() {
  return {
    borderColor: BRAND.line,
  } as const;
}

export function landingIconStyle(tone: LandingTone = "green") {
  const color = landingToneColor(tone);
  return {
    borderColor: `${color}33`,
    backgroundColor: `${color}1f`,
    color,
  } as const;
}

export const AUTH_CLS = {
  root: "w-full [font-family:var(--brand-font-sans)]",
  header: "mb-6 flex items-start justify-between gap-4",
  title:
    "text-[20px] font-extrabold leading-tight tracking-[-0.4px] text-[var(--brand-text)]",
  subtitle: "mt-1 text-[13px] leading-5 text-[var(--brand-text-muted)]",
  switchBtn:
    "shrink-0 text-[13px] font-semibold text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)] disabled:opacity-60",
  message:
    "mb-[14px] rounded-[8px] border px-[13px] py-2.5 text-[12.5px] font-semibold leading-[1.45]",
  messageError:
    "border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.10)] text-[var(--brand-rose)]",
  messageSuccess:
    "border-[rgba(0,212,138,.22)] bg-[rgba(0,212,138,.10)] text-[var(--brand-green)]",
  form: "mt-0 space-y-[14px]",
  formWithHeader: "mt-6 space-y-[14px]",
  fieldGroup: "",
  fieldTop: "mb-1.5 flex items-center justify-between",
  label:
    "text-[11.5px] font-bold uppercase tracking-[0.5px] text-[var(--brand-text-muted)]",
  forgotBtn:
    "text-[11.5px] text-[var(--brand-blue)] transition hover:underline disabled:opacity-60",
  input:
    "w-full rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-[13px] py-[10px] text-[14px] font-normal leading-normal text-[var(--brand-text)] [font-family:var(--brand-font-sans)] placeholder:text-[var(--brand-text-dim)] outline-none transition focus:border-[var(--brand-blue)] focus:ring-0",
  primaryBtn:
    "mt-0 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border-0 bg-[var(--brand-green)] p-[11px] text-[14px] font-[700] leading-none text-[#000] shadow-none [font-family:var(--brand-font-sans)] transition hover:bg-[#00bf7c] disabled:opacity-60",
  toggleRow:
    "mt-[18px] text-center text-[12.5px] text-[var(--brand-text-muted)]",
  toggleBtn:
    "font-[700] text-[var(--brand-green)] [font-family:var(--brand-font-sans)] transition hover:underline disabled:opacity-60",
  divider:
    "my-4 flex items-center gap-2.5 text-[12px] text-[var(--brand-text-dim)] before:h-px before:flex-1 before:bg-[var(--brand-line)] after:h-px after:flex-1 after:bg-[var(--brand-line)]",
  dividerText: "",
  socialGrid: "grid gap-3",
  socialBtn:
    "flex items-center justify-center gap-2 rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-4 py-2.5 text-[13.5px] font-semibold text-[var(--brand-text)] transition hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-line)] disabled:opacity-60",
  disclaimer:
    "mt-4 border-t border-[var(--brand-line)] pt-[14px] text-center text-[11px] leading-[1.5] text-[var(--brand-text-dim)]",
} as const;

export const PWA_CLS = {
  sheetWrap: "fixed inset-x-4 bottom-4 z-50 sm:hidden",
  sheet:
    "rounded-3xl border border-[var(--brand-line-strong)] bg-[var(--brand-bg-card)] px-4 py-4 text-[var(--brand-text)] shadow-[0_24px_60px_rgba(0,0,0,.52)] backdrop-blur",
  icon:
    "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[rgba(0,212,138,.18)] bg-[rgba(0,212,138,.10)] text-sm font-bold text-[var(--brand-green)]",
  eyebrow:
    "text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--brand-green)]",
  title: "mt-1 text-sm font-semibold text-[var(--brand-text)]",
  copy: "mt-1 text-xs leading-relaxed text-[var(--brand-text-muted)]",
  closeBtn:
    "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)] transition hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
  actions: "mt-4 flex gap-2",
  installBtn:
    "inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--brand-green)] px-4 py-3 text-sm font-semibold text-[#000] transition hover:bg-[#00bf7c]",
  laterBtn:
    "inline-flex items-center justify-center rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-4 py-3 text-sm font-semibold text-[var(--brand-text)] transition hover:border-[var(--brand-line-strong)]",
  footer: "mt-3 flex items-center justify-between gap-3 text-xs",
  quietBtn:
    "font-semibold text-[var(--brand-text-muted)] underline-offset-4 transition hover:text-[var(--brand-text)] hover:underline",
  quietText: "text-[var(--brand-text-dim)]",
  hint:
    "mt-3 rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-text-muted)]",
  inlineRoot: "relative",
  inlineBtn:
    "inline-flex items-center justify-center gap-2 rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-2.5 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--brand-text-muted)] shadow-sm transition hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text)]",
  inlineHint:
    "absolute left-0 top-[calc(100%+10px)] z-30 max-w-xs rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-4 py-3 text-xs leading-relaxed text-[var(--brand-text-muted)] shadow-[0_16px_40px_rgba(0,0,0,.34)]",
  strong: "font-semibold text-[var(--brand-text)]",
} as const;

export const ONBOARDING_CLS = {
  shell:
    "min-h-dvh bg-[var(--brand-bg)] text-[var(--brand-text)] [font-family:var(--brand-font-sans)]",
  topbar:
    "flex shrink-0 items-center justify-between border-b border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-4 py-2.5 md:px-5",
  logo: "flex items-center gap-2 text-[15px] font-extrabold tracking-[-0.35px] text-white",
  logoDot:
    "h-2 w-2 rounded-full bg-[var(--brand-green)] shadow-[0_0_8px_var(--brand-green)]",
  topbarRight:
    "flex items-center gap-2 text-[11.5px] text-[var(--brand-text-muted)] sm:gap-2.5",
  topbarLink:
    "inline-flex items-center gap-1 text-[11.5px] text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)]",
  topbarButton:
    "text-[11.5px] text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)]",
  progressWrap:
    "flex shrink-0 items-center overflow-x-auto border-b border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-4 md:px-5",
  progressStep:
    "flex shrink-0 cursor-pointer items-center gap-2 py-2 pr-3 md:pr-4",
  progressConnector:
    "mx-1 h-px w-8 shrink-0 bg-[var(--brand-line)]",
  progressNum:
    "flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2 text-[9px] font-extrabold transition",
  progressLabel:
    "hidden text-[11px] font-semibold text-[var(--brand-text-dim)] transition sm:inline",
  progressLabelActive: "text-[var(--brand-text)]",
  progressLabelDone: "text-[var(--brand-text-muted)]",
  main:
    "flex flex-1 items-start justify-center overflow-y-auto px-5 py-8 md:px-6 md:py-12 lg:pb-[60px]",
  slide: "w-full max-w-[720px] animate-[unmattSlideIn_.3s_ease]",
  eyebrow:
    "mb-2.5 text-[11px] font-bold uppercase tracking-[0.8px] text-[var(--brand-blue)]",
  title:
    "mb-2 text-[24px] font-black leading-[1.2] tracking-[-0.6px] text-white sm:text-[28px]",
  titleAccent: "not-italic text-[var(--brand-green)]",
  sub: `mb-9 ${UI_CLS.contentTextLarge}`,
  qBlock: "mb-[30px]",
  qLabel: "mb-3 text-[13.5px] font-bold leading-[1.4] text-[var(--brand-text)]",
  qIndex: "text-[var(--brand-blue)]",
  optGrid: "grid gap-2.5",
  optGrid1: "grid-cols-1",
  optGrid2: "grid-cols-1 sm:grid-cols-2",
  optGrid3: "grid-cols-2 sm:grid-cols-3",
  opt:
    "flex cursor-pointer items-start gap-3 rounded-[14px] border-2 px-4 py-3.5 text-left transition",
  optSelected: "",
  optRadio:
    "relative mt-px h-[18px] w-[18px] shrink-0 rounded-full border-2 transition after:absolute after:inset-[3px] after:rounded-full after:bg-white after:opacity-0 after:transition",
  optRadioSelected: "",
  optContent: "block min-w-0",
  optTitle: "block mb-0.5 text-[13.5px] font-bold text-[var(--brand-text)]",
  optDesc: "block text-[12px] leading-[1.5] text-[var(--brand-text-muted)]",
  bigOpt:
    "relative flex cursor-pointer flex-col gap-3 overflow-hidden rounded-[14px] border-2 px-[22px] py-6 text-left transition hover:-translate-y-0.5",
  bigOptSelected: "",
  bigOptCheck:
    "absolute right-4 top-4 flex h-[22px] w-[22px] items-center justify-center rounded-full border-2 text-[11px] transition",
  bigOptCheckSelected: "",
  bigOptIcon: "text-[30px] leading-none",
  bigOptContent: "block min-w-0",
  bigOptTitle: "block mb-1 text-[16px] font-extrabold text-[var(--brand-text)]",
  bigOptDesc: "block text-[13px] leading-[1.55] text-[var(--brand-text-muted)]",
  badge:
    "mt-1 inline-flex self-start rounded-[10px] px-2.5 py-1 text-[10.5px] font-bold",
  badgeGreen:
    "border border-[rgba(0,212,138,.2)] bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]",
  badgeBlue:
    "border border-[rgba(79,142,247,.2)] bg-[rgba(79,142,247,.12)] text-[var(--brand-blue)]",
  importPanel:
    "mt-5 rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6",
  dropzone:
    "rounded-[8px] border-2 border-dashed border-[var(--brand-line)] p-8 text-center transition hover:border-[var(--brand-line-strong)]",
  input:
    "w-full rounded-[8px] border-2 border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3.5 py-[11px] text-[14px] leading-normal text-[var(--brand-text)] placeholder:text-[var(--brand-text-dim)] outline-none transition focus:border-[var(--brand-blue)]",
  inputPrefixWrap:
    "flex items-center overflow-hidden rounded-[8px] border-2 border-[var(--brand-line)] bg-[var(--brand-bg-card2)] transition focus-within:border-[var(--brand-blue)]",
  inputPrefix:
    "whitespace-nowrap border-r border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3.5 py-[11px] text-[14px] font-bold text-[var(--brand-text-muted)]",
  inputPrefixField:
    "min-w-0 flex-1 bg-transparent px-3.5 py-[11px] text-[14px] text-[var(--brand-text)] placeholder:text-[var(--brand-text-dim)] outline-none",
  hint: "mt-1.5 text-[11.5px] text-[var(--brand-text-dim)]",
  chipGroup: "flex flex-wrap gap-2",
  chip:
    "cursor-pointer select-none rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3.5 py-[7px] text-[12.5px] font-semibold text-[var(--brand-text-muted)] transition hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
  chipSelected:
    "border-[var(--brand-blue)] bg-[rgba(79,142,247,.1)] text-[var(--brand-text)]",
  riskPreview:
    "mt-5 flex items-center gap-4 rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-5 py-4 transition",
  riskPreviewIdle: "opacity-[.35]",
  riskTrack: "flex items-center gap-1",
  riskSeg:
    "h-2 w-7 rounded bg-[var(--brand-bg-card)] border border-[var(--brand-line)]",
  riskSegGreen: "border-[var(--brand-green)] bg-[var(--brand-green)]",
  riskSegBlue:
    "border-[var(--brand-blue)] bg-[var(--brand-blue)] shadow-[0_0_6px_rgba(79,142,247,.4)]",
  riskSegAmber: "border-[var(--brand-amber)] bg-[var(--brand-amber)]",
  riskSegRose:
    "border-[var(--brand-rose)] bg-[var(--brand-rose)] shadow-[0_0_6px_rgba(248,113,113,.4)]",
  riskMeta:
    "mb-[7px] text-[11px] uppercase tracking-[0.5px] text-[var(--brand-text-dim)]",
  riskLabel:
    "mb-0.5 text-[12px] uppercase tracking-[0.5px] text-[var(--brand-text-dim)]",
  riskName: "text-[16px] font-extrabold",
  riskNameGreen: "text-[var(--brand-green)]",
  riskNameBlue: "text-[var(--brand-blue)]",
  riskNameAmber: "text-[var(--brand-amber)]",
  riskNameRose: "text-[var(--brand-rose)]",
  riskDesc: "mt-0.5 text-[12px] text-[var(--brand-text-muted)]",
  summary:
    "mb-7 rounded-[14px] border border-[rgba(0,212,138,.18)] bg-[linear-gradient(135deg,rgba(0,212,138,.06),rgba(79,142,247,.05))] px-[22px] py-5",
  summaryTitle:
    "mb-3 text-[12px] font-bold uppercase tracking-[0.5px] text-[var(--brand-text-muted)]",
  summaryRows: "flex flex-col gap-[7px]",
  summaryRow: "flex items-center justify-between gap-4 text-[13px]",
  summaryKey: "text-[var(--brand-text-muted)]",
  summaryValue: "text-right font-bold text-[var(--brand-text)]",
  nav:
    "mt-9 flex items-center justify-between gap-4 border-t border-[var(--brand-line)] pt-6",
  navLeft: "text-[12.5px] text-[var(--brand-text-dim)]",
  btnGroup: "flex gap-2.5",
  btn:
    "inline-flex cursor-pointer items-center gap-[7px] rounded-[8px] border-0 px-[22px] py-[11px] text-[14px] font-bold leading-none transition disabled:cursor-not-allowed disabled:opacity-50",
  btnBack:
    "border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)] hover:bg-[var(--brand-line)] hover:text-[var(--brand-text)]",
  btnNext: "bg-[var(--brand-blue)] text-white hover:bg-[#3a7de8]",
  btnBuild:
    "bg-[var(--brand-green)] px-7 py-[13px] text-[15px] text-[#000] hover:bg-[#00bf7c]",
  midLoader:
    "fixed inset-0 z-[480] flex items-center justify-center bg-[rgba(8,10,15,.72)] px-5 backdrop-blur-[10px]",
  midLoaderCard:
    "relative w-full max-w-[420px] overflow-hidden rounded-[20px] border border-[rgba(0,212,138,.2)] bg-[var(--brand-bg-card)] px-7 py-8 text-center shadow-[0_28px_90px_rgba(0,0,0,.55)] before:pointer-events-none before:absolute before:-right-14 before:-top-14 before:h-40 before:w-40 before:rounded-full before:bg-[radial-gradient(circle,rgba(0,212,138,.16)_0%,transparent_68%)]",
  midLoaderTitle:
    "relative text-[19px] font-black tracking-[-0.35px] text-[var(--brand-text)]",
  midLoaderSub: `relative mt-2 ${UI_CLS.contentTextTight}`,
  midLoaderSteps:
    "relative mt-5 grid grid-cols-3 gap-2 text-[10.5px] font-bold uppercase tracking-[0.5px] text-[var(--brand-text-dim)]",
  midLoaderStepItem:
    "text-center leading-[1.45] break-words px-1",
  midLoaderStepsLong:
    "relative mt-5 grid grid-cols-1 gap-3 text-[var(--brand-text-dim)] sm:grid-cols-2",
  midLoaderStepCard:
    "rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-3 text-left text-[11px] font-bold leading-[1.55] tracking-[0.01em]",
  overlay:
    "fixed inset-0 z-[500] flex flex-col items-center justify-center gap-5 bg-[var(--brand-bg)] px-6 text-center text-[var(--brand-text)]",
  genTitle: "text-[22px] font-black tracking-[-0.4px]",
  genSub: `max-w-[380px] ${UI_CLS.contentTextLarge}`,
  genSteps: "mt-2 flex w-full max-w-[360px] flex-col gap-2",
  genStep:
    "flex items-center gap-2.5 rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3.5 py-2.5 text-left text-[13px] text-[var(--brand-text-dim)] transition",
  genStepActive:
    "border-[rgba(79,142,247,.3)] text-[var(--brand-text)]",
  genStepDone:
    "border-[rgba(0,212,138,.25)] text-[var(--brand-text)]",
  error:
    "mt-4 rounded-[8px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.10)] px-4 py-3 text-sm font-semibold text-[var(--brand-rose)]",
} as const;

const LANDING_CONTAINER = "mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-10";

export const LANDING_CLS = {
  main: "min-h-dvh overflow-x-clip text-[var(--brand-text)]",
  backdrop:
    "pointer-events-none absolute -top-[60px] left-[40%] h-[600px] w-[600px] bg-[radial-gradient(circle,rgba(79,142,247,.07)_0%,transparent_70%)]",
  container: LANDING_CONTAINER,

  nav: {
    header:
      "sticky top-0 z-40 border-b bg-[rgba(13,15,20,.92)] backdrop-blur",
    inner:
      `${LANDING_CONTAINER} flex h-[64px] items-center justify-between gap-4`,
    logo:
      "flex items-center gap-2 text-[18px] font-extrabold leading-none tracking-[-0.4px] text-white",
    logoDot:
      "h-[9px] w-[9px] rounded-full bg-[var(--brand-green)] shadow-[0_0_8px_var(--brand-green)]",
    links: "hidden items-center gap-0.5 lg:flex",
    link:
      "rounded-[8px] px-3 py-1.5 text-[13.5px] font-medium text-[var(--brand-text-muted)] transition hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text)]",
    actions: "flex items-center gap-2",
    ghostBtn:
      "inline-flex items-center justify-center rounded-[8px] border px-4 py-[7px] text-[13px] font-bold leading-none text-[var(--brand-text-muted)] transition hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
    greenBtn:
      "inline-flex items-center justify-center rounded-[8px] bg-[var(--brand-green)] px-4 py-[7px] text-[13px] font-bold leading-none text-[#071224] transition hover:bg-[#00bf7c]",
  },

  ticker: {
    shell: "overflow-hidden border-b bg-[var(--brand-bg-card)] py-[7px]",
    track:
      "unmatt-ticker-track flex w-max animate-[unmattTicker_30s_linear_infinite] gap-8",
    item:
      "flex items-center gap-2 text-[12px] text-[var(--brand-text-muted)]",
    name: "font-semibold text-[var(--brand-text)]",
    value: "font-semibold text-[var(--brand-text)]",
    separator: "h-3 w-px bg-[var(--brand-line)]",
  },

  hero: {
    section: "relative scroll-mt-24 overflow-hidden",
    grid:
      `${LANDING_CONTAINER} relative grid grid-cols-1 gap-10 py-14 sm:py-16 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-center lg:gap-[60px] lg:py-20`,
    title:
      "mb-5 mt-5 max-w-[620px] text-[28px] font-black leading-[1.08] tracking-[-1.5px] text-[var(--brand-text)] sm:text-[36px] lg:text-[48px]",
    titleAccent: "font-black not-italic text-[var(--brand-green)]",
    copy: `mb-8 max-w-[500px] ${UI_CLS.contentTextLarge}`,
    steps: "mb-9 flex flex-wrap items-center gap-0",
    stats: "flex flex-wrap gap-6",
    statValue:
      "text-[26px] font-black leading-none tracking-[-0.6px]",
    statLabel:
      "mt-0.5 text-[11px] font-semibold uppercase tracking-[0.5px] text-[var(--brand-text-dim)]",
  },

  login: {
    panel:
      "relative z-[1] mx-auto w-full max-w-[400px] rounded-[20px] border bg-[var(--brand-bg-card)] p-8 shadow-[0_20px_60px_rgba(0,0,0,.5)]",
    header: "mb-6",
    title:
      "text-[20px] font-extrabold leading-tight tracking-[-0.4px] text-[var(--brand-text)]",
    copy: "mt-1 text-[13px] leading-5 text-[var(--brand-text-muted)]",
    formWrap: "mt-0",
  },

  band: {
    trust: "border-y bg-[var(--brand-bg-card)] py-6",
    trustGrid:
      `${LANDING_CONTAINER} grid grid-cols-1 gap-5 text-[13px] text-[var(--brand-text-muted)] sm:grid-cols-2 xl:grid-cols-4`,
  },

  section: {
    base: LANDING_CONTAINER,
    roomy: `${LANDING_CONTAINER} scroll-mt-24 py-14 sm:py-20`,
    bottom: `${LANDING_CONTAINER} scroll-mt-24 pb-14 sm:pb-20`,
    faq: `${LANDING_CONTAINER} scroll-mt-24 pb-14 sm:pb-20`,
    head: "max-w-[620px]",
    headCentered: "mx-auto max-w-[620px] text-center",
    label:
      "mb-3 text-[11px] font-bold uppercase tracking-[1px] text-[var(--brand-blue)]",
    title:
      "mb-[14px] text-[28px] font-black leading-[1.15] tracking-[-0.8px] text-[var(--brand-text)] sm:text-[34px]",
    titleAccent: "not-italic text-[var(--brand-green)]",
    copy: `max-w-[560px] ${UI_CLS.contentTextLarge}`,
    grid4: "mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-4",
    grid3: "mt-12 grid gap-[18px] lg:grid-cols-3",
    faqList: "mx-auto mt-10 grid max-w-[720px] gap-2",
    whyGrid:
      "mt-12 grid gap-10 lg:grid-cols-[1fr_1fr] lg:items-center lg:gap-[60px]",
  },

  card: {
    trust:
      "flex items-start gap-2.5 text-left leading-6",
    info: "rounded-[14px] border bg-[var(--brand-bg-card)] px-5 py-6",
    feature: "rounded-[14px] border bg-[var(--brand-bg-card)] px-[22px] py-[26px]",
    reason:
      "flex items-start gap-[14px] rounded-[8px] border bg-[var(--brand-bg-card)] px-[18px] py-4 transition hover:border-[var(--brand-line-strong)]",
    faq: "group rounded-[8px] border bg-[var(--brand-bg-card)]",
    cta:
      "flex flex-col gap-6 rounded-[20px] border bg-[var(--brand-bg-card)] p-6 sm:p-8 lg:flex-row lg:items-center lg:justify-between lg:p-10",
    ctaTitle:
      "text-[26px] font-black leading-tight tracking-[-0.6px] text-[var(--brand-text)] sm:text-[30px]",
    ctaCopy: `mt-2 max-w-2xl ${UI_CLS.contentTextLarge}`,
  },

  eyebrow:
    "mb-5 inline-flex items-center gap-2 rounded-full border border-[rgba(0,212,138,.18)] bg-[rgba(0,212,138,.08)] px-3 py-1 text-[11.5px] font-bold uppercase tracking-[0.8px] text-[var(--brand-green)]",
  step:
    "inline-flex items-center gap-2 text-[13px] font-medium text-[var(--brand-text-muted)]",
  stepIndex:
    "grid h-[22px] w-[22px] place-items-center rounded-full border border-[rgba(79,142,247,.22)] bg-[rgba(79,142,247,.12)] text-[10px] font-extrabold text-[var(--brand-blue)]",
  stepArrow:
    "mx-2.5 text-[14px] text-[var(--brand-text-dim)]",

  why: {
    visual:
      "relative overflow-hidden rounded-[14px] border bg-[var(--brand-bg-card)] p-6 before:pointer-events-none before:absolute before:-right-10 before:-top-10 before:h-[200px] before:w-[200px] before:bg-[radial-gradient(circle,rgba(0,212,138,.08)_0%,transparent_70%)]",
    visualTitle:
      "mb-4 text-[12px] font-bold uppercase tracking-[0.6px] text-[var(--brand-text-muted)]",
    chartRow: "mb-2.5 flex h-[90px] items-end gap-2",
    bar: "flex-1 rounded-t-[4px] transition hover:opacity-80",
    chartLabels: "flex gap-2 text-[10px] text-[var(--brand-text-dim)]",
    chartLabel: "flex-1 text-center",
    note: "mt-2 text-[11px] text-[var(--brand-text-dim)]",
    metricRow:
      "mt-[18px] flex gap-3 border-t border-[var(--brand-line)] pt-4",
    metric: "flex-1",
    metricValue:
      "text-[20px] font-black leading-none tracking-[-0.4px]",
    metricLabel:
      "mt-0.5 text-[10.5px] leading-snug text-[var(--brand-text-dim)]",
    points: "flex flex-col gap-[18px]",
    pointIcon: "mt-px shrink-0 text-[22px] leading-none",
    pointTitle:
      "mb-1 text-[13.5px] font-bold text-[var(--brand-text)]",
    pointDesc:
      "text-[12.5px] leading-[1.55] text-[var(--brand-text-muted)]",
  },

  footer: {
    shell: "border-t bg-[var(--brand-bg-card)]",
    inner:
      `${LANDING_CONTAINER} flex flex-col gap-6 py-8 text-[12px] text-[var(--brand-text-dim)] xl:flex-row xl:items-center xl:justify-between`,
    logo: "flex items-center gap-2 text-[15px] font-extrabold text-white",
    links: "flex flex-wrap gap-5 text-[12.5px]",
    link: "hover:text-[var(--brand-text)]",
  },
} as const;

export const BRAND_THEME_CSS = `
:root {
  --brand-bg: ${BRAND.bg};
  --brand-bg-card: ${BRAND.bgCard};
  --brand-bg-card2: ${BRAND.bgCard2};
  --brand-line: ${BRAND.line};
  --brand-line-soft: ${BRAND.lineSoft};
  --brand-line-strong: ${BRAND.lineStrong};
  --brand-green: ${BRAND.green};
  --brand-blue: ${BRAND.blue};
  --brand-purple: ${BRAND.purple};
  --brand-amber: ${BRAND.orange};
  --brand-rose: ${BRAND.rose};
  --brand-teal: ${BRAND.cyan};
  --brand-text: ${BRAND.text};
  --brand-text-muted: ${BRAND.textMuted};
  --brand-text-dim: ${BRAND.textDim};
  --brand-font-sans: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  --background: ${BRAND.bg};
  --foreground: ${BRAND.text};
}

html {
  background: ${BRAND.bg};
  scroll-behavior: smooth;
}

@keyframes unmattTicker {
  0% { transform: translateX(0); }
  100% { transform: translateX(-50%); }
}

@keyframes unmattSlideIn {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes unmattLoaderSweep {
  0% { transform: translateX(-115%); }
  55%, 100% { transform: translateX(215%); }
}

@media (prefers-reduced-motion: reduce) {
  .unmatt-ticker-track { animation: none !important; }
}

body {
  background: ${APP_BG} !important;
  background-attachment: fixed;
  color: ${BRAND.text} !important;
  font-family: var(--brand-font-sans) !important;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

body::selection,
::selection {
  background: rgba(0, 212, 138, 0.26);
  color: ${BRAND.text};
}

a,
button,
input,
textarea,
select {
  transition:
    background-color .15s ease,
    border-color .15s ease,
    color .15s ease,
    box-shadow .15s ease,
    transform .15s ease;
}

input,
textarea,
select {
  color-scheme: dark;
}

button:focus-visible,
a:focus-visible,
input:focus-visible,
textarea:focus-visible,
select:focus-visible {
  outline: 2px solid rgba(0, 212, 138, 0.28);
  outline-offset: 2px;
}

.bg-white,
.bg-white\\/95,
.bg-white\\/92,
.bg-white\\/90,
.bg-white\\/85,
.bg-white\\/80,
.bg-white\\/60 {
  background-color: ${BRAND.bgCard} !important;
}

.bg-slate-50,
.bg-slate-50\\/70,
.bg-slate-50\\/60,
.bg-slate-100 {
  background-color: ${BRAND.bgCard2} !important;
}

.text-slate-950,
.text-slate-900,
.text-slate-800,
.text-black,
.text-black\\/50 {
  color: ${BRAND.text} !important;
}

.text-slate-700,
.text-slate-600 {
  color: ${BRAND.textMuted} !important;
}

.text-slate-500,
.text-slate-400 {
  color: ${BRAND.textDim} !important;
}

.border-slate-200,
.border-slate-200\\/70,
.border-slate-300,
.border-black\\/10,
.border-white\\/12 {
  border-color: ${BRAND.line} !important;
}

.shadow-sm,
.shadow-xl,
.shadow-2xl {
  box-shadow: ${SHADOW.soft} !important;
}

.hover\\:bg-slate-50:hover,
.hover\\:bg-white:hover {
  background-color: ${BRAND.bgCard2} !important;
}

.hover\\:text-slate-900:hover {
  color: ${BRAND.text} !important;
}

.bg-rose-50,
.hover\\:bg-rose-50:hover {
  background-color: rgba(248, 113, 113, 0.10) !important;
}

.text-rose-800,
.text-rose-700 {
  color: ${BRAND.rose} !important;
}

.border-rose-200,
.border-rose-200\\/70 {
  border-color: rgba(248, 113, 113, 0.22) !important;
}

.bg-emerald-50,
.bg-emerald-50\\/70 {
  background-color: rgba(0, 212, 138, 0.10) !important;
}

.text-emerald-800,
.text-emerald-700 {
  color: ${BRAND.green} !important;
}

.border-emerald-200,
.border-emerald-200\\/70,
.border-teal-200,
.border-teal-200\\/70 {
  border-color: rgba(0, 212, 138, 0.18) !important;
}

.bg-teal-50,
.bg-teal-100 {
  background-color: rgba(0, 212, 138, 0.10) !important;
}

.text-teal-800,
.text-teal-700 {
  color: ${BRAND.green} !important;
}

.border-amber-200,
.border-amber-200\\/70 {
  border-color: rgba(251, 191, 36, 0.18) !important;
}

.bg-amber-50,
.bg-amber-100 {
  background-color: rgba(251, 191, 36, 0.10) !important;
}

.text-amber-800,
.text-amber-700 {
  color: ${BRAND.orange} !important;
}

.rounded-full {
  border-radius: 999px;
}

[data-ob-progress-num] {
  background: var(--brand-bg-card2);
  border-color: var(--brand-line);
  color: var(--brand-text-dim);
}

[data-ob-progress-num][data-state="active"] {
  background: var(--brand-blue);
  border-color: var(--brand-blue);
  color: #fff;
  box-shadow: 0 0 12px rgba(79, 142, 247, 0.4);
}

[data-ob-progress-num][data-state="done"] {
  background: rgba(0, 212, 138, 0.15);
  border-color: var(--brand-green);
  color: var(--brand-green);
}

[data-ob-option],
[data-ob-big-option] {
  background: var(--brand-bg-card);
  border-color: var(--brand-line);
}

[data-ob-option]:hover,
[data-ob-big-option]:hover {
  background: var(--brand-bg-card2);
  border-color: var(--brand-line-strong);
}

[data-ob-option][data-selected="true"] {
  background: rgba(79, 142, 247, 0.06);
  border-color: var(--brand-blue);
  box-shadow: 0 0 0 1px rgba(79, 142, 247, 0.12);
}

[data-ob-option][data-selected="true"]:hover {
  background: rgba(79, 142, 247, 0.06);
  border-color: var(--brand-blue);
}

[data-ob-radio] {
  background: var(--brand-bg-card2);
  border-color: var(--brand-line);
}

[data-ob-option][data-selected="true"] [data-ob-radio] {
  background: var(--brand-blue);
  border-color: var(--brand-blue);
}

[data-ob-option][data-selected="true"] [data-ob-radio]::after {
  opacity: 1;
}

[data-ob-big-option][data-selected="true"] {
  background: rgba(79, 142, 247, 0.05);
  border-color: var(--brand-blue);
  box-shadow: 0 0 0 1px rgba(79, 142, 247, 0.12);
}

[data-ob-big-option][data-selected="true"]:hover {
  border-color: var(--brand-blue);
}

[data-ob-big-check] {
  background: var(--brand-bg-card2);
  border-color: var(--brand-line);
  color: transparent;
}

[data-ob-big-option][data-selected="true"] [data-ob-big-check] {
  background: var(--brand-blue);
  border-color: var(--brand-blue);
  color: #fff;
}
`;

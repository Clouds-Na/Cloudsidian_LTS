// 界面层 · ASM 汇编 / Verilog / VHDL 硬件与底层描述语言高亮纯规则（F-58-3 从需求之一）
// 三个独立纯函数：ASM 区分指令列与操作数列；Verilog 用 // 注释与宏/位宽字面量；VHDL 只用 -- 行注释。
// 零 Vue / DOM / Electron 依赖，仅 import 底层角色类型，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface HdlTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

function toSet(words: string): ReadonlySet<string> {
  return new Set(words.trim().split(/\s+/).filter(Boolean))
}

function isIdentStart(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z_]/.test(ch))
}

function isIdentChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch))
}

// ============================================================================
// ASM 汇编（x86 Intel/NASM 风格为主）
// ============================================================================

const ASM_KEYWORDS = toSet(
  'mov movzx movsx lea push pop call ret retf jmp je jz jne jnz jl jle jg jge ja jae jb jbe jc jnc js jns jo jno jp jnp add sub adc sbb inc dec mul imul div idiv neg cmp test and or xor not shl shr sal sar rol ror nop leave enter int syscall hlt cli sti loop loopne rep movsb movsq stosb lodsb cmpsb section global extern bits org db dw dd dq times equ'
)
const ASM_REGISTERS = toSet(
  'rax rbx rcx rdx rsi rdi rsp rbp r8 r9 r10 r11 r12 r13 r14 r15 eax ebx ecx edx esi edi esp ebp ax bx cx dx si di sp bp al ah bl bh cl ch dl dh rip cs ds es fs gs ss'
)

/**
 * ASM 词法扫描：
 * - atInstrPos 区分指令列与操作数列：仅指令列（行首或 标签: 之后的首个助记符/伪指令）染 keyword 蓝，
 *   操作数列中的同名跳转标签（如 jnz loop 的 loop）不当作指令染色；
 * - 寄存器名在指令列或操作数列均染 special 亮青；后接冒号的标签定义不染并保持指令列位置；
 * - 分号（与行首井号）注释绿、引号串暖橘、0x 与 0FFh 后缀数字浅绿。
 */
export function computeAsmTokens(codeText: string): HdlTokenRange[] {
  const out: HdlTokenRange[] = []
  const n = codeText.length
  let i = 0
  let atLineStart = true
  let atInstrPos = true

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }
    if (ch === '\n' || ch === '\r') {
      i++
      atLineStart = true
      atInstrPos = true
      continue
    }
    if (ch === ';' || (ch === '#' && atLineStart)) {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      atLineStart = false
      continue
    }
    if (ch === "'" || ch === '"') {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') {
          i += 2
          continue
        }
        if (codeText[i] === q) {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      atLineStart = false
      atInstrPos = false
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      if (ch === '0' && /[xXbB]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9a-fA-F]/.test(codeText[i])) i++
        if (codeText[i] === 'h' || codeText[i] === 'H') i++
      }
      push(start, i, 'number')
      atLineStart = false
      atInstrPos = false
      continue
    }
    if (isIdentStart(ch) || (ch === '.' && isIdentStart(codeText[i + 1]))) {
      const start = i
      if (ch === '.') i++
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      let k = i
      while (codeText[k] === ' ' || codeText[k] === '\t') k++
      if (codeText[k] === ':') {
        i = k
        atInstrPos = true
      } else {
        const low = word.toLowerCase()
        if (ASM_REGISTERS.has(low)) {
          push(start, i, 'special')
          atInstrPos = false
        } else if (atInstrPos && ASM_KEYWORDS.has(low)) {
          push(start, i, 'keyword')
          atInstrPos = false
        } else if (atInstrPos) {
          atInstrPos = false
        }
      }
      atLineStart = false
      continue
    }

    atLineStart = false
    i++
  }

  return out
}

// ============================================================================
// Verilog
// ============================================================================

const VERILOG_KEYWORDS = toSet(
  'module endmodule input output inout wire reg logic signed unsigned integer time real parameter localparam assign always always_ff always_comb always_latch initial begin end if else case casez casex endcase default for while repeat forever function endfunction task endtask generate endgenerate genvar typedef enum struct packed import posedge negedge'
)

/**
 * Verilog 词法扫描：
 * - 双斜杠行注释与块注释绿（不认 --）；反引号宏/编译指令与 $ 系统任务（$display 等）special 亮青；
 * - 带位宽字面量（如 8'hFF、4'b1010、1'b0）与普通数字整段 number 浅绿；字符串暖橘；常用关键字 keyword 蓝。
 */
export function computeVerilogTokens(codeText: string): HdlTokenRange[] {
  const out: HdlTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }
    if (ch === '/' && codeText[i + 1] === '/') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      const end = codeText.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
      push(start, i, 'comment')
      continue
    }
    if (ch === '"') {
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') {
          i += 2
          continue
        }
        if (codeText[i] === '"') {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (ch === '`' && isIdentStart(codeText[i + 1])) {
      let p = i + 2
      while (p < n && isIdentChar(codeText[p])) p++
      push(i, p, 'special')
      i = p
      continue
    }
    if (ch === '$' && isIdentStart(codeText[i + 1])) {
      let p = i + 2
      while (p < n && isIdentChar(codeText[p])) p++
      push(i, p, 'special')
      i = p
      continue
    }
    if (/[0-9]/.test(ch)) {
      const m = /^\d+'[sS]?[bBoOdDhH][0-9a-fA-FxzXZ_]+/.exec(codeText.slice(i, i + 48))
      if (m) {
        push(i, i + m[0].length, 'number')
        i += m[0].length
        continue
      }
      const start = i
      while (i < n && /[0-9_]/.test(codeText[i])) i++
      push(start, i, 'number')
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      if (VERILOG_KEYWORDS.has(codeText.slice(start, i))) push(start, i, 'keyword')
      continue
    }

    i++
  }

  return out
}

// ============================================================================
// VHDL
// ============================================================================

const VHDL_KEYWORDS = toSet(
  'library use entity architecture is begin end port signal variable constant type subtype function procedure process package body return if then elsif else case when loop for while next exit component generic map of to downto range others open all in out inout after and or not nand nor xor xnor with select generate attribute configuration'
)
const VHDL_CONSTANTS = toSet('true false')

/**
 * VHDL 词法扫描：
 * - 唯一行注释为双横线 --（绝不把双斜杠当注释）；
 * - 单引号单字符（如逻辑值字符）与双引号串（支持双引号双写转义）以及 b/x/o 位串前缀整体染 string 暖橘；
 * - 关键字与 true/false 常量均大小写不敏感查表；普通数字 number 浅绿。
 */
export function computeVhdlTokens(codeText: string): HdlTokenRange[] {
  const out: HdlTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }
    if (ch === '-' && codeText[i + 1] === '-') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (
      (ch === 'b' || ch === 'B' || ch === 'x' || ch === 'X' || ch === 'o' || ch === 'O') &&
      codeText[i + 1] === '"' &&
      !isIdentChar(codeText[i - 1])
    ) {
      const start = i
      i += 2
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '"') {
          if (codeText[i + 1] === '"') {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (ch === '"') {
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '"') {
          if (codeText[i + 1] === '"') {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (
      ch === "'" &&
      codeText[i + 1] &&
      codeText[i + 1] !== '\n' &&
      codeText[i + 1] !== "'" &&
      codeText[i + 2] === "'"
    ) {
      push(i, i + 3, 'string')
      i += 3
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      while (i < n && /[0-9_]/.test(codeText[i])) i++
      if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
        i++
        while (i < n && /[0-9_]/.test(codeText[i])) i++
      }
      push(start, i, 'number')
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i).toLowerCase()
      if (VHDL_CONSTANTS.has(word)) push(start, i, 'constant')
      else if (VHDL_KEYWORDS.has(word)) push(start, i, 'keyword')
      continue
    }

    i++
  }

  return out
}

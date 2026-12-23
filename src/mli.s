/* ProDOS MLI bridge + $0300 chain-loader trampoline for BEVERAGE.SYSTEM */
        .section .bss
        .global mli_status, mli_saved_zp
mli_status:   .byte 0
mli_saved_zp: .space 192

        .section .data
        .global mli_open_params, mli_close_params, mli_read_params
        .global mli_prefix_params, mli_eof_params
mli_open_params:   .byte 3,0,0,0,0,0
mli_close_params:  .byte 1,0
mli_read_params:   .byte 4,0,0,0,0,0,0,0
mli_prefix_params: .byte 1,0,0
mli_eof_params:    .byte 2,0,0,0,0

        .section .text
        .global mli_open, mli_close, mli_read
        .global mli_get_prefix, mli_set_prefix, mli_get_eof, mli_get_time
        .global mli_quit, mli_chain_to_2000, mli_install_quit_handler

        .macro CALL_MLI name, opcode, params
\name:
        LDX #0
.save\@:
        LDA $00,X
        STA mli_saved_zp,X
        INX
        CPX #$C0
        BNE .save\@
        JSR $BF00
        .byte \opcode
        .word \params
        STA mli_status
        LDX #0
.restore\@:
        LDA mli_saved_zp,X
        STA $00,X
        INX
        CPX #$C0
        BNE .restore\@
        LDA mli_status
        RTS
        .endmacro

        CALL_MLI mli_open,       $C8, mli_open_params
        CALL_MLI mli_close,      $CC, mli_close_params
        CALL_MLI mli_read,       $CA, mli_read_params
        CALL_MLI mli_get_prefix, $C7, mli_prefix_params
        CALL_MLI mli_set_prefix, $C6, mli_prefix_params
        CALL_MLI mli_get_eof,    $D1, mli_eof_params
        CALL_MLI mli_get_time,   $82, $0000

/* mli_chain_to_2000(uint8_t refnum):
 * Copies a tiny self-contained trampoline to $0300 that reads the already-open
 * ProDOS SYS file directly into $2000 (up to $7600 bytes), closes all files,
 * cleans up the Apple II display, and jumps to $2000.
 * Never returns on success. */
mli_chain_to_2000:
        SEI
        CLD
        TAY                ; save refnum in Y
        LDX #0
.copy_tramp:
        LDA tramp_src,X
        STA $0300,X
        INX
        CPX #(tramp_end - tramp_src)
        BNE .copy_tramp
        STY $033D          ; patch refnum into read_params+1 at $033C
        JMP $0300

tramp_src:
        ; Note: assembled relative to tramp_src, copied to $0300!
        ; Use fixed addresses matching $0300 layout.
        .byte $D8                   ; 0300: CLD
        .byte $A2, $FF              ; 0301: LDX #$FF
        .byte $9A                   ; 0303: TXS
        .byte $20, $00, $BF         ; 0304: JSR $BF00 (READ)
        .byte $CA                   ; 0307: opcode READ
        .byte $3C, $03              ; 0308: .word $033C
        .byte $B0, $27              ; 030A: BCS fail ($0333)
        .byte $20, $00, $BF         ; 030C: JSR $BF00 (CLOSE ALL)
        .byte $CC                   ; 030F: opcode CLOSE
        .byte $44, $03              ; 0310: .word $0344
        .byte $A9, $00              ; 0312: LDA #0
        .byte $8D, $0C, $C0         ; 0314: STA $C00C (40-col)
        .byte $8D, $0E, $C0         ; 0317: STA $C00E (primary charset)
        .byte $8D, $51, $C0         ; 031A: STA $C051 (TEXT on)
        .byte $8D, $54, $C0         ; 031D: STA $C054 (PAGE1)
        .byte $20, $39, $FB         ; 0320: JSR $FB39 (SETTXT)
        .byte $20, $93, $FE         ; 0323: JSR $FE93 (SETVID -> CSW=$FDF0)
        .byte $20, $89, $FE         ; 0326: JSR $FE89 (SETKBD -> KSW=$FD1B)
        .byte $20, $58, $FC         ; 0329: JSR $FC58 (HOME)
        .byte $A2, $00              ; 032C: LDX #0
        .byte $EA                   ; 032E: NOP (keep SEI to avoid unclaimed IRQ in BASIC STARTUP)
        .byte $4C, $00, $20         ; 032F: JMP $2000
        ; 0332 padding
        .byte $EA
        ; 0333: fail -> QUIT to Bitsy Bye
        .byte $20, $00, $BF         ; 0333: JSR $BF00 (QUIT)
        .byte $65                   ; 0336: opcode QUIT
        .byte $46, $03              ; 0337: .word $0346
        .byte $4C, $33, $03         ; 0339: JMP $0333
        ; 033C: read_params (8 bytes)
        .byte $04, $00              ; count=4, refnum (patched at $033D!)
        .byte $00, $20              ; data_buf = $2000
        .byte $00, $76              ; request_count = $7600 (30208 bytes)
        .byte $00, $00              ; trans_count
        ; 0344: close_params (2 bytes: refnum 0 = close all)
        .byte $01, $00
        ; 0346: quit_params (4 bytes)
        .byte $04, $00, $00, $00, $00, $00, $00
tramp_end:

/* mli_install_quit_handler():
 * Installs a tiny self-contained ProDOS QUIT selector at $D100 in LC Bank 2
 * so exiting any launched app via MLI QUIT ($65) reloads /BEVERAGE/BEVERAGE.SYSTEM
 * instead of dropping to Bitsy Bye. */
mli_install_quit_handler:
        SEI
        BIT $C083          ; LC Bank 2 RAM read+write
        BIT $C083
        LDX #0
.copy_quit:
        LDA quit_to_bev_src,X
        STA $D100,X
        INX
        CPX #(quit_to_bev_end - quit_to_bev_src)
        BNE .copy_quit
        BIT $C082          ; restore ROM read, write-protect LC RAM
        CLI
        RTS

quit_to_bev_src:
        ; Runs at $1000 when ProDOS MLI QUIT ($65) copies LC2 $D100 -> $1000.
        .byte $D8                   ; 1000: CLD
        .byte $A2, $FF              ; 1001: LDX #$FF
        .byte $9A                   ; 1003: TXS
        .byte $78                   ; 1004: SEI
        .byte $A9, $00              ; 1005: LDA #0 (reset Apple IIe memory banking)
        .byte $8D, $00, $C0         ; 1007: STA $C000 (80STORE off)
        .byte $8D, $02, $C0         ; 100A: STA $C002 (RAMRD main)
        .byte $8D, $04, $C0         ; 100D: STA $C004 (RAMWRT main)
        .byte $8D, $08, $C0         ; 1010: STA $C008 (ALTZP main)
        ; Reset ProDOS BITMAP ($BF58..$BF6F) so $2000 and $9600 are free
        .byte $A2, $17              ; 1013: LDX #$17
        .byte $A9, $00              ; 1015: LDA #$00
        .byte $9D, $58, $BF         ; 1017: STA $BF58,X
        .byte $CA                   ; 101A: DEX
        .byte $10, $FA              ; 101B: BPL $1017
        .byte $A9, $CF              ; 101D: LDA #$CF
        .byte $8D, $58, $BF         ; 101F: STA $BF58
        .byte $A9, $01              ; 1022: LDA #$01
        .byte $8D, $6F, $BF         ; 1024: STA $BF6F
        ; CLOSE ALL in case exiting game left open files
        .byte $20, $00, $BF         ; 1027: JSR $BF00 (CLOSE ALL)
        .byte $CC                   ; 102A: opcode CLOSE
        .byte $82, $10              ; 102B: .word $1082
        ; SET_PREFIX "/BEVERAGE/"
        .byte $20, $00, $BF         ; 102D: JSR $BF00 (SET_PREFIX)
        .byte $C6                   ; 1030: opcode SET_PREFIX
        .byte $71, $10              ; 1031: .word $1071
        .byte $B0, $39              ; 1033: BCS fail ($106E)
        ; OPEN "BEVERAGE.SYSTEM" (io_buffer=$9600)
        .byte $20, $00, $BF         ; 1035: JSR $BF00 (OPEN)
        .byte $C8                   ; 1038: opcode OPEN
        .byte $74, $10              ; 1039: .word $1074
        .byte $B0, $31              ; 103B: BCS fail ($106E)
        .byte $AD, $79, $10         ; 103D: LDA $1079 (open refnum)
        .byte $8D, $7B, $10         ; 1040: STA $107B (read refnum)
        ; READ up to $7600 bytes to $2000
        .byte $20, $00, $BF         ; 1043: JSR $BF00 (READ)
        .byte $CA                   ; 1046: opcode READ
        .byte $7A, $10              ; 1047: .word $107A
        .byte $B0, $23              ; 1049: BCS fail ($106E)
        ; CLOSE ALL
        .byte $20, $00, $BF         ; 104B: JSR $BF00 (CLOSE ALL)
        .byte $CC                   ; 104E: opcode CLOSE
        .byte $82, $10              ; 104F: .word $1082
        ; Restore ROM + 40-col text screen + CSW/KSW (keep SEI)
        .byte $2C, $82, $C0         ; 1051: BIT $C082 (ROMIN)
        .byte $A9, $00              ; 1054: LDA #0
        .byte $8D, $0C, $C0         ; 1056: STA $C00C (40-col)
        .byte $8D, $0E, $C0         ; 1059: STA $C00E (primary charset)
        .byte $8D, $51, $C0         ; 105C: STA $C051 (TEXT on)
        .byte $8D, $54, $C0         ; 105F: STA $C054 (PAGE1)
        .byte $20, $39, $FB         ; 1062: JSR $FB39 (SETTXT)
        .byte $20, $93, $FE         ; 1065: JSR $FE93 (SETVID)
        .byte $20, $89, $FE         ; 1068: JSR $FE89 (SETKBD)
        .byte $4C, $00, $20         ; 106B: JMP $2000
        ; 106E: fail -> hang
        .byte $4C, $6E, $10         ; 106E: JMP $106E
        ; 1071: pfx_params
        .byte $01, $84, $10
        ; 1074: open_params (io_buffer=$9600, refnum at $1079)
        .byte $03, $8F, $10, $00, $96, $00
        ; 107A: read_params (refnum at $107B, buf=$2000, len=$7600)
        .byte $04, $00, $00, $20, $00, $76, $00, $00
        ; 1082: close_params (refnum=0 close all)
        .byte $01, $00
        ; 1084: "/BEVERAGE/"
        .byte 10, '/','B','E','V','E','R','A','G','E','/'
        ; 108F: "BEVERAGE.SYSTEM"
        .byte 15, 'B','E','V','E','R','A','G','E','.','S','Y','S','T','E','M'
quit_to_bev_end:

        .global mli_quit
mli_quit:
        SEI
        CLD
        LDX #$FF
        TXS
        LDA #0
        STA $C00C
        STA $C00E
        STA $C051
        STA $C054
        JSR $FB39
        JSR $FC58
        CLI
        JSR $BF00
        .byte $65
        .word quit_params
quit_returned:
        JMP quit_returned

        .section .rodata
quit_params:
        .byte 4,0
        .word 0
        .byte 0
        .word 0

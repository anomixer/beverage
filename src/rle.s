/* Fast 65C02 RLE decoder to VERA DATA0 ($C203 or $C403).
 * Stream format (same as tools/build_about.py):
 *   0x00       : end of stream
 *   0x01..0x7F : literal run of n raw bytes
 *   0x80..0xFF : repeat next 1 byte ((n & 0x7F) + 2) times (2..129)
 *
 * We keep the decoder buffer at $9A00..$A9FF (4 KB) and refill via
 * ProDOS MLI READ callback only when pos >= avail. */

        .section .bss
        .global rle_ptr_lo, rle_ptr_hi, rle_avail_lo, rle_avail_hi
        .global rle_ref, rle_eof, rle_slot_hi, rle_status
rle_ptr_lo:   .byte 0
rle_ptr_hi:   .byte 0
rle_avail_lo: .byte 0
rle_avail_hi: .byte 0
rle_ref:      .byte 0
rle_eof:      .byte 0
rle_slot_hi:  .byte 0
rle_status:   .byte 0

        .section .text
        .global rle_decode_to_vram

/* rle_decode_to_vram():
 * Assumes:
 *   - rle_ref is open ProDOS refnum positioned right after 512B palette
 *   - rle_ptr_lo/hi and rle_avail_lo/hi reflect any leftover bytes in $9A00..$A9FF
 *   - rle_slot_hi is $C2 (Slot 2) or $C4 (Slot 4)
 *   - VERA ADDR0 is already pointing to destination VRAM with inc=+1
 * Uses ZP $02/$03 temporarily (saved/restored by caller-safe save in rle_zp). */
rle_decode_to_vram:
        LDA rle_slot_hi
        STA .lit_st+2
        STA .rep_st+2
        LDA #$03
        STA .lit_st+1
        STA .rep_st+1

        LDA $02
        PHA
        LDA $03
        PHA
        LDA rle_ptr_lo
        STA $02
        LDA rle_ptr_hi
        STA $03

.next_cmd:
        JSR .get_byte
        BCS .done              ; EOF or error
        CMP #$00
        BEQ .done              ; 0x00 = end of stream
        BMI .repeat_run        ; 0x80..0xFF = repeat

        /* Literal run: A = 1..127 bytes */
        TAX
.lit_loop:
        JSR .get_byte
        BCS .done
.lit_st:
        STA $C203              ; self-patched to $C203 or $C403
        DEX
        BNE .lit_loop
        BRA .next_cmd

.repeat_run:
        /* Repeat run: count = (A & 0x7F) + 2 */
        AND #$7F
        CLC
        ADC #2
        TAX
        JSR .get_byte
        BCS .done
.rep_loop:
.rep_st:
        STA $C203              ; self-patched to $C203 or $C403
        DEX
        BNE .rep_loop
        BRA .next_cmd

.done:
        PLA
        STA $03
        PLA
        STA $02
        RTS

/* Reads next byte into A from $9A00..$A9FF buffer, refilling via MLI READ if needed.
 * Returns Carry=1 on EOF/error. Preserves X. */
.get_byte:
        LDA rle_avail_lo
        ORA rle_avail_hi
        BNE .have_byte
        LDA rle_eof
        BNE .at_eof
        /* Refill buffer from ProDOS (4096 bytes into $9A00) */
        PHX
        LDA rle_ref
        STA mli_read_params+1
        STZ mli_read_params+2
        LDA #$9A
        STA mli_read_params+3
        STZ mli_read_params+4
        LDA #$10
        STA mli_read_params+5
        STZ mli_read_params+6
        STZ mli_read_params+7
        /* Save $02/$03? mli_read saves/restores $00..$BF! */
        JSR mli_read
        STA rle_status
        LDA mli_read_params+6
        STA rle_avail_lo
        LDA mli_read_params+7
        STA rle_avail_hi
        PLX
        LDA #$00
        STA $02
        LDA #$9A
        STA $03
        /* Check got == 0 or fatal error (not 0 and not $4C EOF) */
        LDA rle_avail_lo
        ORA rle_avail_hi
        BEQ .at_eof
        LDA rle_status
        BEQ .chk_short
        CMP #$4C
        BEQ .mark_eof
        SEC
        RTS
.chk_short:
        LDA rle_avail_hi
        CMP #$10
        BCS .have_byte
.mark_eof:
        LDA #1
        STA rle_eof

.have_byte:
        LDA ($02)
        INC $02
        BNE .dec_avail
        INC $03
.dec_avail:
        PHA
        LDA rle_avail_lo
        BNE .dec_lo
        DEC rle_avail_hi
.dec_lo:
        DEC rle_avail_lo
        PLA
        CLC
        RTS

.at_eof:
        SEC
        RTS

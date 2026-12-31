package gpdf

import (
	"encoding/binary"
	"errors"
	"fmt"
	"sort"

	"github.com/gpdf-dev/gpdf/pdf/font"
)

type sfntTable struct {
	tag    string
	offset uint32
	length uint32
}

func embeddable(data []byte, sh *shaper, runes map[rune]bool) (*font.TrueTypeFont, error) {
	full, err := font.ParseTrueType(data)
	if err != nil {
		return nil, err
	}
	if len(runes) == 0 {
		return full, nil
	}
	sub, err := subsetFace(data, sh.cmap, runes)
	if err != nil {
		return full, nil
	}
	parsed, err := font.ParseTrueType(sub)
	if err != nil {
		return full, nil
	}
	return parsed, nil
}

type glyphSets struct {
	regular map[rune]bool
	bold    map[rune]bool
	italic  map[rune]bool
}

func (g glyphSets) forStyle(bold, italic bool) map[rune]bool {
	if italic {
		return g.italic
	}
	if bold {
		return g.bold
	}
	return g.regular
}

func collectRunes(pages []*page) glyphSets {
	gs := glyphSets{
		regular: map[rune]bool{},
		bold:    map[rune]bool{},
		italic:  map[rune]bool{},
	}
	for _, p := range pages {
		for _, prim := range p.prims {
			r, ok := prim.(run)
			if !ok {
				continue
			}
			set := gs.forStyle(r.bold, r.italic)
			for _, c := range r.text {
				set[c] = true
			}
		}
	}
	return gs
}

func subsetFace(data []byte, cmap map[rune]int, runes map[rune]bool) ([]byte, error) {
	tabs, err := readTableDir(data)
	if err != nil {
		return nil, err
	}
	head, ok := tabs["head"]
	if !ok {
		return nil, errors.New("subset: font has no head table")
	}
	maxp, ok := tabs["maxp"]
	if !ok {
		return nil, errors.New("subset: font has no maxp table")
	}
	glyf, ok := tabs["glyf"]
	if !ok {
		return nil, errors.New("subset: font has no glyf table")
	}
	loca, ok := tabs["loca"]
	if !ok {
		return nil, errors.New("subset: font has no loca table")
	}

	numGlyphs := int(binary.BigEndian.Uint16(data[maxp.offset+4 : maxp.offset+6]))
	indexToLoc := binary.BigEndian.Uint16(data[head.offset+50 : head.offset+52])

	locaOffsets, err := readLoca(data, loca, int(indexToLoc), numGlyphs)
	if err != nil {
		return nil, err
	}

	keep := make([]bool, numGlyphs)
	keep[0] = true
	for r := range runes {
		gid, ok := cmap[r]
		if !ok || gid < 0 || gid >= numGlyphs {
			continue
		}
		keep[gid] = true
	}

	pending := make([]int, 0, len(runes)+1)
	for gid, k := range keep {
		if k {
			pending = append(pending, gid)
		}
	}
	for len(pending) > 0 {
		gid := pending[len(pending)-1]
		pending = pending[:len(pending)-1]
		start, end := locaOffsets[gid], locaOffsets[gid+1]
		if end <= start || end > uint32(len(data)) {
			continue
		}
		for _, comp := range compositeComponents(data, glyf.offset+start, glyf.offset+end) {
			if comp < 0 || comp >= numGlyphs || keep[comp] {
				continue
			}
			keep[comp] = true
			pending = append(pending, comp)
		}
	}

	newGlyf, newLoca, format := compactGlyf(data, glyf.offset, locaOffsets, keep)

	keptRunes := make(map[rune]bool, len(runes))
	for r := range runes {
		keptRunes[r] = true
	}
	newCmap, err := buildCmap(cmap, keptRunes, keep)
	if err != nil {
		return nil, err
	}

	var tables []sfntOut
	keep8 := func(tag string) {
		if t, ok := tabs[tag]; ok {
			tables = append(tables, sfntOut{tag: tag, data: data[t.offset : t.offset+t.length]})
		}
	}
	tables = append(tables,
		sfntOut{tag: "cmap", data: newCmap},
		sfntOut{tag: "glyf", data: newGlyf},
		sfntOut{tag: "head", data: headTable(data, head, format)},
		sfntOut{tag: "loca", data: newLoca},
		sfntOut{tag: "maxp", data: data[maxp.offset : maxp.offset+maxp.length]},
		sfntOut{tag: "post", data: postV3()},
	)
	keep8("hhea")
	keep8("hmtx")
	keep8("name")
	keep8("OS/2")

	out, err := encodeSfnt(tables)
	if err != nil {
		return nil, err
	}
	if err := applyCheckSumAdjustment(out); err != nil {
		return nil, err
	}
	return out, nil
}

func compositeComponents(data []byte, start, end uint32) []int {
	if end-start < 10 || end > uint32(len(data)) {
		return nil
	}
	base := int(start)
	if int16(binary.BigEndian.Uint16(data[base:base+2])) >= 0 {
		return nil
	}
	var out []int
	p := base + 10
	for p+4 <= int(end) {
		flags := binary.BigEndian.Uint16(data[p : p+2])
		out = append(out, int(binary.BigEndian.Uint16(data[p+2:p+4])))
		p += 4
		if flags&0x0001 != 0 {
			p += 4
		} else {
			p += 2
		}
		switch {
		case flags&0x0008 != 0:
			p += 2
		case flags&0x0040 != 0:
			p += 4
		case flags&0x0080 != 0:
			p += 8
		}
		if flags&0x0020 == 0 {
			break
		}
	}
	return out
}

func compactGlyf(data []byte, glyfBase uint32, offsets []uint32, keep []bool) ([]byte, []byte, int) {
	var body []byte
	newOff := make([]uint32, len(offsets))
	for gid := range offsets {
		newOff[gid] = uint32(len(body))
		if gid == len(offsets)-1 {
			break
		}
		if !keep[gid] {
			continue
		}
		start, end := offsets[gid], offsets[gid+1]
		if end <= start || glyfBase+end > uint32(len(data)) {
			continue
		}
		body = append(body, data[glyfBase+start:glyfBase+end]...)
		if len(body)%2 == 1 {
			body = append(body, 0)
		}
	}
	for gid := len(newOff) - 2; gid >= 0; gid-- {
		if !keep[gid] {
			newOff[gid] = newOff[gid+1]
		}
	}

	format := 1
	loca := make([]byte, 0, 4*len(newOff))
	maxOff := uint32(0)
	for _, o := range newOff {
		if o > maxOff {
			maxOff = o
		}
	}
	if maxOff%2 == 0 && maxOff/2 <= 0xFFFF {
		format = 0
		loca = make([]byte, 0, 2*len(newOff))
		for _, o := range newOff {
			loca = appendU16(loca, uint16(o/2))
		}
	} else {
		for _, o := range newOff {
			loca = appendU32(loca, o)
		}
	}
	return body, loca, format
}

func buildCmap(cmap map[rune]int, runes map[rune]bool, keep []bool) ([]byte, error) {
	type pair struct{ cp, gid uint16 }
	var segs []pair
	for r := range runes {
		if r >= 0x10000 {
			return nil, fmt.Errorf("subset: rune %U is outside the basic multilingual plane", r)
		}
		gid, ok := cmap[r]
		if !ok || gid < 0 || gid >= len(keep) || !keep[gid] {
			continue
		}
		segs = append(segs, pair{cp: uint16(r), gid: uint16(gid)})
	}
	sort.Slice(segs, func(i, j int) bool { return segs[i].cp < segs[j].cp })

	type seg struct{ first, last, delta uint16 }
	var runs []seg
	for _, p := range segs {
		if len(runs) > 0 {
			last := &runs[len(runs)-1]
			if uint32(p.cp) == uint32(last.last)+1 && uint32(p.gid) == uint32(last.delta)+uint32(last.last)+1 {
				last.last = p.cp
				continue
			}
		}
		runs = append(runs, seg{first: p.cp, last: p.cp, delta: p.gid - p.cp})
	}
	runs = append(runs, seg{first: 0xFFFF, last: 0xFFFF, delta: 1})

	segCount := len(runs)
	sub := make([]byte, 0, 16+8*segCount)
	sub = appendU16(sub, 4)
	sub = appendU16(sub, 0)
	sub = appendU16(sub, 0)
	sub = appendU16(sub, uint16(segCount*2))
	sub = appendU16(sub, uint16(2*pow2Floor(segCount)))
	sub = appendU16(sub, uint16(pow2Floor(segCount)))
	sub = appendU16(sub, uint16(segCount*2-2*pow2Floor(segCount)))
	for _, s := range runs {
		sub = appendU16(sub, s.last)
	}
	sub = appendU16(sub, 0)
	for _, s := range runs {
		sub = appendU16(sub, s.first)
	}
	for _, s := range runs {
		sub = appendU16(sub, s.delta)
	}
	for range runs {
		sub = appendU16(sub, 0)
	}
	binary.BigEndian.PutUint16(sub[2:], uint16(len(sub)))

	out := make([]byte, 0, 12+len(sub))
	out = appendU16(out, 0)
	out = appendU16(out, 1)
	out = appendU16(out, 3)
	out = appendU16(out, 1)
	out = appendU32(out, 12)
	return append(out, sub...), nil
}

func headTable(data []byte, head sfntTable, format int) []byte {
	out := make([]byte, head.length)
	copy(out, data[head.offset:head.offset+head.length])
	binary.BigEndian.PutUint16(out[50:], uint16(format))
	binary.BigEndian.PutUint32(out[8:12], 0)
	return out
}

func postV3() []byte {
	out := make([]byte, 32)
	binary.BigEndian.PutUint32(out[0:], 0x00030000)
	binary.BigEndian.PutUint32(out[4:], 0)
	binary.BigEndian.PutUint16(out[8:], 0)
	binary.BigEndian.PutUint16(out[10:], 0)
	binary.BigEndian.PutUint32(out[12:], 1)
	binary.BigEndian.PutUint32(out[16:], 0)
	binary.BigEndian.PutUint32(out[20:], 0)
	binary.BigEndian.PutUint32(out[24:], 0)
	binary.BigEndian.PutUint32(out[28:], 0)
	return out
}

type sfntOut struct {
	tag  string
	data []byte
}

func encodeSfnt(tables []sfntOut) ([]byte, error) {
	tables = append([]sfntOut(nil), tables...)
	sort.Slice(tables, func(i, j int) bool { return tables[i].tag < tables[j].tag })

	n := len(tables)
	if n == 0 {
		return nil, errors.New("subset: no tables to write")
	}
	log2n := pow2Floor(n)
	dirLen := 16 * pow2Floor(n)

	d := make([]byte, 0, 12+16*n)
	d = appendU32(d, 0x00010000)
	d = appendU16(d, uint16(n))
	d = appendU16(d, uint16(dirLen))
	d = appendU16(d, uint16(log2n))
	d = appendU16(d, uint16(16*n-dirLen))

	type entry struct {
		tag            string
		checksum       uint32
		offset, length uint32
	}
	entries := make([]entry, 0, n)
	var body []byte
	base := len(d) + 16*n
	for _, t := range tables {
		for len(body)%4 != 0 {
			body = append(body, 0)
		}
		e := entry{tag: t.tag, offset: uint32(base + len(body)), length: uint32(len(t.data))}
		e.checksum = tableChecksum(t.data)
		entries = append(entries, e)
		body = append(body, t.data...)
	}
	for len(body)%4 != 0 {
		body = append(body, 0)
	}
	for _, e := range entries {
		d = append(d, e.tag...)
		d = appendU32(d, e.checksum)
		d = appendU32(d, e.offset)
		d = appendU32(d, e.length)
	}

	out := append(d, body...)
	return out, nil
}

func applyCheckSumAdjustment(out []byte) error {
	n := int(binary.BigEndian.Uint16(out[4:6]))
	for i := 0; i < n; i++ {
		o := 12 + 16*i
		if o+16 > len(out) || string(out[o:o+4]) != "head" {
			continue
		}
		at := int(binary.BigEndian.Uint32(out[o+8:o+12])) + 8
		if at+4 > len(out) {
			return errors.New("subset: head table offset is out of range")
		}
		binary.BigEndian.PutUint32(out[at:at+4], 0)
		binary.BigEndian.PutUint32(out[at:at+4], 0xB1B0AFBA-tableChecksum(out))
		return nil
	}
	return errors.New("subset: built font without a head table")
}

func pow2Floor(n int) int {
	p := 1
	for p*2 <= n {
		p *= 2
	}
	return p
}

func readTableDir(data []byte) (map[string]sfntTable, error) {
	if len(data) < 12 {
		return nil, errors.New("subset: font too short")
	}
	n := int(binary.BigEndian.Uint16(data[4:6]))
	out := make(map[string]sfntTable, n)
	for i := 0; i < n; i++ {
		o := 12 + 16*i
		if o+16 > len(data) {
			return nil, errors.New("subset: truncated table directory")
		}
		t := sfntTable{
			tag:    string(data[o : o+4]),
			offset: binary.BigEndian.Uint32(data[o+8 : o+12]),
			length: binary.BigEndian.Uint32(data[o+12 : o+16]),
		}
		if uint64(t.offset)+uint64(t.length) > uint64(len(data)) {
			return nil, fmt.Errorf("subset: table %q runs past the end of the font", t.tag)
		}
		out[t.tag] = t
	}
	return out, nil
}

func readLoca(data []byte, loca sfntTable, format, numGlyphs int) ([]uint32, error) {
	need := numGlyphs + 1
	stride := 2
	if format == 1 {
		stride = 4
	}
	if int(loca.length) < need*stride {
		return nil, errors.New("subset: loca table is too short for maxp.numGlyphs")
	}
	out := make([]uint32, need)
	base := int(loca.offset)
	for i := 0; i < need; i++ {
		if stride == 2 {
			out[i] = uint32(binary.BigEndian.Uint16(data[base+2*i:base+2*i+2])) * 2
		} else {
			out[i] = binary.BigEndian.Uint32(data[base+4*i : base+4*i+4])
		}
	}
	return out, nil
}

func tableChecksum(data []byte) uint32 {
	var sum uint32
	for i := 0; i+4 <= len(data); i += 4 {
		sum += binary.BigEndian.Uint32(data[i : i+4])
	}
	if r := len(data) % 4; r != 0 {
		var tail [4]byte
		copy(tail[:], data[len(data)-r:])
		sum += binary.BigEndian.Uint32(tail[:])
	}
	return sum
}

func appendU16(b []byte, v uint16) []byte { return append(b, byte(v>>8), byte(v)) }

func appendU32(b []byte, v uint32) []byte {
	return append(b, byte(v>>24), byte(v>>16), byte(v>>8), byte(v))
}

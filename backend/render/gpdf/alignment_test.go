package gpdf

import (
	"reflect"
	"testing"
)

func pointerFree(t reflect.Type) bool {
	switch t.Kind() {
	case reflect.Bool,
		reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64,
		reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64,
		reflect.Uintptr, reflect.Float32, reflect.Float64, reflect.Complex64, reflect.Complex128:
		return true
	case reflect.Array:
		return pointerFree(t.Elem())
	case reflect.Struct:
		for i := 0; i < t.NumField(); i++ {
			if !pointerFree(t.Field(i).Type) {
				return false
			}
		}
		return true
	default:
		return false
	}
}

func TestHotTypesArePointerFirst(t *testing.T) {
	for _, v := range []any{
		box{}, run{}, picture{}, clippedFill{}, gradient{}, glyphRun{},
		totalRow{}, Face{}, Engine{}, lazy{},
	} {
		typ := reflect.TypeOf(v)
		t.Run(typ.Name(), func(t *testing.T) {
			seenPointerFree := false
			for i := 0; i < typ.NumField(); i++ {
				f := typ.Field(i)
				if pointerFree(f.Type) {
					seenPointerFree = true
					continue
				}
				if seenPointerFree {
					t.Errorf("field %s (%s) holds a pointer but follows a pointer-free field, "+
						"so the collector scans past it; move it above %s",
						f.Name, f.Type, typ.Field(i-1).Name)
				}
			}
		})
	}
}

func TestHotTypeSizes(t *testing.T) {
	for _, tc := range []struct {
		value any
		want  uintptr
	}{
		{box{}, 104}, {run{}, 72}, {picture{}, 56}, {clippedFill{}, 72},
		{gradient{}, 88}, {glyphRun{}, 40}, {totalRow{}, 56},
		{Face{}, 104}, {Engine{}, 424}, {lazy{}, 40},
	} {
		typ := reflect.TypeOf(tc.value)
		if got := typ.Size(); got > tc.want {
			t.Errorf("%s is %d bytes, budget is %d; a field was added in a position that pads", typ.Name(), got, tc.want)
		}
	}
}

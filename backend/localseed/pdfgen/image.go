package pdfgen

import (
	"bytes"
	"compress/zlib"
	"fmt"
	"image"
	"math"
)

type ImagePage struct {
	Width         int
	Height        int
	RGB           []byte
	RotateDegrees float64
}

func NewImagePage(source image.Image, rotateDegrees float64) ImagePage {
	bounds := source.Bounds()
	width, height := bounds.Dx(), bounds.Dy()
	rgb := make([]byte, width*height*3)
	index := 0
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			red, green, blue, _ := source.At(x, y).RGBA()
			rgb[index] = byte(red >> 8)
			rgb[index+1] = byte(green >> 8)
			rgb[index+2] = byte(blue >> 8)
			index += 3
		}
	}
	return ImagePage{Width: width, Height: height, RGB: rgb, RotateDegrees: rotateDegrees}
}

func BuildImagePDF(pages []ImagePage) []byte {
	converted := make([]Page, len(pages))
	for index := range pages {
		image := pages[index]
		converted[index] = Page{Image: &image}
	}
	return BuildMixed(converted)
}

func imageStream(page ImagePage) []byte {
	var compressed bytes.Buffer
	writer := zlib.NewWriter(&compressed)
	_, _ = writer.Write(page.RGB)
	_ = writer.Close()
	header := fmt.Sprintf(
		"<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB "+
			"/BitsPerComponent 8 /Filter /FlateDecode /Length %d >>\nstream\n",
		page.Width, page.Height, compressed.Len())
	var object bytes.Buffer
	object.WriteString(header)
	object.Write(compressed.Bytes())
	object.WriteString("\nendstream")
	return object.Bytes()
}

func pageDictionaryWithImage(imageObject, contentObject int) []byte {
	return []byte(fmt.Sprintf(
		"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.0f %.0f] "+
			"/Resources << /XObject << /Im0 %d 0 R >> >> /Contents %d 0 R >>",
		pageWidth, pageHeight, imageObject, contentObject))
}

func imageContent(page ImagePage) string {
	radians := page.RotateDegrees * math.Pi / 180
	cosine, sine := math.Cos(radians), math.Sin(radians)
	centerX, centerY := pageWidth/2, pageHeight/2
	return fmt.Sprintf(
		"q\n1 0 0 1 %.4f %.4f cm\n%.6f %.6f %.6f %.6f 0 0 cm\n"+
			"1 0 0 1 %.4f %.4f cm\n%.4f 0 0 %.4f 0 0 cm\n/Im0 Do\nQ\n",
		centerX, centerY, cosine, sine, -sine, cosine, -centerX, -centerY,
		pageWidth, pageHeight)
}

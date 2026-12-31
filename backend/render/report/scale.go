package report

import "math"

type Scale struct {
	Min   float64
	Max   float64
	Step  float64
	Ticks []float64
}

const DefaultTargetTicks = 5

func NiceScale(min, max float64, targetTicks int) Scale {
	if targetTicks < 2 {
		targetTicks = 2
	}
	if math.IsNaN(min) || math.IsNaN(max) || math.IsInf(min, 0) || math.IsInf(max, 0) {
		return Scale{Min: 0, Max: 1, Step: 0.2, Ticks: []float64{0, 0.2, 0.4, 0.6, 0.8, 1}}
	}
	if min > max {
		min, max = max, min
	}

	if min > 0 {
		min = 0
	}
	if max < 0 {
		max = 0
	}
	if min == 0 && max == 0 {
		max = 1
	}

	intervals := float64(targetTicks - 1)
	step := niceStep((max - min) / intervals)
	if step <= 0 || math.IsInf(step, 0) || math.IsNaN(step) {
		step = 1
	}

	niceMin := math.Floor(min/step+1e-9) * step
	niceMax := math.Ceil(max/step-1e-9) * step
	if niceMin == 0 {
		niceMin = 0
	}
	if niceMax == 0 {
		niceMax = 0
	}

	count := int(math.Round((niceMax - niceMin) / step))
	if count < 1 {
		count = 1
	}
	ticks := make([]float64, 0, count+1)
	for i := 0; i <= count; i++ {
		value := roundTick(niceMin+float64(i)*step, step)
		if value == 0 {
			value = 0
		}
		ticks = append(ticks, value)
	}

	return Scale{Min: niceMin, Max: niceMax, Step: step, Ticks: ticks}
}

func niceStep(raw float64) float64 {
	if raw <= 0 || math.IsNaN(raw) || math.IsInf(raw, 0) {
		return 1
	}
	exponent := math.Floor(math.Log10(raw))
	base := math.Pow(10, exponent)
	switch fraction := raw / base; {
	case fraction < 1.5:
		return base
	case fraction < 3:
		return 2 * base
	case fraction < 7:
		return 5 * base
	default:
		return 10 * base
	}
}

func roundTick(value, step float64) float64 {
	if step <= 0 || math.IsInf(step, 0) || math.IsNaN(step) {
		return value
	}
	decimals := -int(math.Floor(math.Log10(step)))
	if decimals < 0 {
		decimals = 0
	}
	if decimals > 15 {
		decimals = 15
	}
	factor := math.Pow(10, float64(decimals))
	return math.Round(value*factor) / factor
}

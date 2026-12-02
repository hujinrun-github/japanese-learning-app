package translation

import (
	"regexp"
	"strconv"
	"strings"
)

// Match whole measured-number tokens so an unsupported numeral cannot have
// just its final digits converted. Decimal expressions remain a single token.
var chineseMeasuredNumber = regexp.MustCompile(`([0-9零〇一二两三四五六七八九十百千万亿]+(?:[.点][0-9零〇一二两三四五六七八九十百千万亿]+)?)[ \t]*(小时|分钟|公里|日元|年级|点|时|分|秒|年|月|日|号|天|周|个|位|本|元|岁|人|米|次|件|块)([儿兒]?)`)

func canonicalChineseNumbers(value string) string {
	return chineseMeasuredNumber.ReplaceAllStringFunc(value, func(measured string) string {
		parts := chineseMeasuredNumber.FindStringSubmatch(measured)
		// 一点儿 expresses a small amount rather than a clock time.
		if parts[2] == "点" && parts[3] != "" {
			return measured
		}
		numeral, unit := parts[1], parts[2]
		if strings.ContainsAny(numeral, ".点") {
			return measured
		}
		if _, err := strconv.ParseUint(numeral, 10, 64); err == nil {
			return numeral + unit + parts[3]
		}
		if unit == "年" {
			if year, ok := chineseYearDigits(numeral); ok {
				return year + unit + parts[3]
			}
		}
		if number, ok := chineseMeasuredInteger(numeral); ok {
			return strconv.Itoa(number) + unit + parts[3]
		}
		return measured
	})
}

func chineseYearDigits(value string) (string, bool) {
	runes := []rune(value)
	if len(runes) != 4 || runes[0] == '零' || runes[0] == '〇' {
		return "", false
	}
	var year strings.Builder
	for _, r := range runes {
		digit, ok := chineseNumeralDigit(r)
		if !ok || r == '两' {
			return "", false
		}
		year.WriteByte(byte('0' + digit))
	}
	return year.String(), true
}

func chineseNumeralDigit(r rune) (int, bool) {
	if r == '〇' {
		return 0, true
	}
	if r == '两' {
		return 2, true
	}
	for digit, candidate := range []rune("零一二三四五六七八九") {
		if candidate == r {
			return digit, true
		}
	}
	return 0, false
}

func chineseMeasuredInteger(value string) (int, bool) {
	runes := []rune(value)
	if len(runes) > 7 {
		return 0, false
	}
	number, pending := 0, 0
	for index, r := range runes {
		if digit, ok := chineseNumeralDigit(r); ok {
			pending = pending*10 + digit
			continue
		}
		unit := 0
		switch r {
		case '十':
			unit = 10
		case '百':
			unit = 100
		case '千':
			unit = 1000
		default:
			return 0, false
		}
		if index == 0 && r == '十' {
			pending = 1
		}
		number += pending * unit
		pending = 0
	}
	number += pending
	if number > 9999 {
		return 0, false
	}
	// Requiring the ordinary place-value spelling excludes approximations
	// such as 三四 and ambiguous shortened forms such as 一百二.
	normalized := strings.NewReplacer("两", "二", "〇", "零").Replace(value)
	return number, normalized == chineseIntegerSpelling(number)
}

func chineseIntegerSpelling(number int) string {
	if number == 0 {
		return "零"
	}
	digits := []rune("零一二三四五六七八九")
	units := []rune("千百十")
	var spelling strings.Builder
	needsZero := false
	for index, place := range []int{1000, 100, 10, 1} {
		digit := number / place
		number %= place
		if digit == 0 {
			needsZero = spelling.Len() > 0 && number > 0
			continue
		}
		if needsZero {
			spelling.WriteRune('零')
			needsZero = false
		}
		if place != 10 || digit != 1 || spelling.Len() > 0 {
			spelling.WriteRune(digits[digit])
		}
		if place > 1 {
			spelling.WriteRune(units[index])
		}
	}
	return spelling.String()
}

package translation

import "testing"

func TestCanonicalChineseNumbers(t *testing.T) {
	tests := []struct {
		name, input, want string
	}{
		{"hour", "每天早上七点起床。", "每天早上7点起床。"},
		{"half past", "八点半去学校。", "8点半去学校。"},
		{"two digit hour", "大约十一点睡觉。", "大约11点睡觉。"},
		{"twenty three", "二十三点睡觉。", "23点睡觉。"},
		{"duration", "工作两小时。", "工作2小时。"},
		{"thousands", "三千日元。", "3000日元。"},
		{"mixed place values", "两千五百日元。", "2500日元。"},
		{"school grade", "三年级的学生。", "3年级的学生。"},
		{"year digits", "二〇二六年三月五日。", "2026年3月5日。"},
		{"year with zero glyph", "二零二六年。", "2026年。"},
		{"place value year", "二千零二十六年。", "2026年。"},
		{"internal zero", "一千零五元。", "1005元。"},
		{"internal hundred", "一千二百零三元。", "1203元。"},
		{"zero", "零元。", "0元。"},
		{"counter", "有四个人。", "有4个人。"},
		{"child after counter", "一位儿童。", "1位儿童。"},
		{"son after counter", "一个儿子。", "1个儿子。"},
		{"Arabic spacing", "每天早上7 点起床。", "每天早上7点起床。"},
		{"Chinese spacing", "每天早上七 点起床。", "每天早上7点起床。"},
		{"line spacing", "工作两\t小时。", "工作2小时。"},
		{"Arabic is unchanged", "每天早上，7点起床。", "每天早上，7点起床。"},
		{"digit spacing preserved", "编号是1 2。", "编号是1 2。"},
		{"digit spacing before unit preserved", "有1 2个人。", "有1 2个人。"},
		{"approximate count preserved", "有三四个人。", "有三四个人。"},
		{"ambiguous hundreds preserved", "价格一百二元。", "价格一百二元。"},
		{"ambiguous thousands preserved", "价格一千二元。", "价格一千二元。"},
		{"unsupported large amount preserved", "一万三千日元。", "一万三千日元。"},
		{"decimal preserved", "价格是1.5元。", "价格是1.5元。"},
		{"Chinese decimal preserved", "价格是三点五元。", "价格是三点五元。"},
		{"negative preserved", "温度是-5度。", "温度是-5度。"},
		{"question preserved", "七点起床？", "7点起床？"},
		{"ordinary words preserved", "一直一起学习。", "一直一起学习。"},
		{"small amount preserved", "再做一点儿。", "再做一点儿。"},
		{"digit sequence outside year preserved", "二〇二六元。", "二〇二六元。"},
		{"leading zero preserved", "编号是007号。", "编号是007号。"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			if got := canonicalChineseNumbers(tc.input); got != tc.want {
				t.Errorf("canonicalChineseNumbers(%q) = %q, want %q", tc.input, got, tc.want)
			}
		})
	}
}

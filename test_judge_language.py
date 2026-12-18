"""离线复测：python -B -m unittest -v test_judge_language。所有样本均由虚拟菜单生成。"""
from itertools import permutations, product
import unittest

from language import MENU, PLACES, parse


class JudgeLanguage(unittest.TestCase):
    def test_compact_orders(self):
        # 19 道菜 × 5 个公共点位 × 4! 种连写顺序 = 2,280 句。
        for dish, place in product(MENU, PLACES):
            expected = dict(item=dish + " × 2", place=place, deadline="12:25", points=6)
            for tokens in permutations(("两份" + dish, place, "12:25", "6积分")):
                phrase = "".join(tokens)
                self.assertEqual(parse(phrase), expected, phrase)

    def test_canonical_round_trip(self):
        # 19 道菜 × 4 个数量 × 30 种口味组合 = 2,280 个菜单回读。
        tastes = [
            "", "不要辣椒", "不要辣", "不加辣", "不吃辣", "不辣", "微辣", "少辣",
            "中辣", "加辣", "少油", "少盐", "加饭", "微辣、不要香菜", "去蒜、少油、加饭",
        ] + [x+y for x, y in product(("去", "不要", "不加"), ("香菜", "洋葱", "葱花", "葱", "蒜"))]
        for dish, qty, taste in product(MENU, (1, 2, 10, 99), tastes):
            item = f"{dish} × {qty}" + (f"（{taste}）" if taste else "")
            self.assertEqual(parse(item), dict(item=item, place="", deadline="", points=None), item)

    def test_cash_is_never_a_tip(self):
        for x in ("6元5分", "现金6分", "给1块钱6分", "¥5分", "人民币六分", "6分钱",
                  "0积分", "31积分", "1.5积分", "两三积分", "不要6积分", "5到6积分", "6分之一",
                  "6积分还是8积分", "12:25分送到", "12点25分", "十二点二十五分前"):
            self.assertIsNone(parse(x)["points"], x)

    def test_no_malformed_hours(self):
        for x in ("25:61", "13:60", "12:25:05", "12:5.5", "12:005", "12:00或12:30前",
                  "11:55可取餐", "12点出餐", "上午十二点六十分", "-1:15"):
            self.assertEqual(parse(x)["deadline"], "", x)
        self.assertEqual(parse("11:50可取，12:25前送到")["deadline"], "12:25")
        self.assertEqual(parse("中午十二点零五分之前")["deadline"], "12:05")

    def test_no_fake_meeting_points(self):
        for x in ("13号楼", "15栋", "3号楼北门", "5号楼西门", "5号楼999室", "三号楼还是五号楼"):
            self.assertEqual(parse(x)["place"], "", x)
        for x in ("三幢", "3号楼", "三栋", "3号楼大厅"):
            self.assertEqual(parse(x+"6积分")["place"], "3号楼大堂", x)

    def test_ambiguous_item_is_not_one(self):
        for x in ("1.5份鸡腿饭", "-1份鸡腿饭", "两三份鸡腿饭", "一到两份鸡腿饭", "半份鸡腿饭",
                  "鸡腿饭×-1", "鸡腿饭×1.5", "不要份鸡腿饭", "不要鸡腿饭", "鸡腿饭不要了", "鸡腿饭或热干面", "鸡腿饭改成汉堡"):
            self.assertEqual(parse(x)["item"], "", x)
        self.assertEqual(parse("请带牛肉面，不要香菜")["item"], "牛肉面 × 1（不要香菜）")

    def test_explicit_revisions(self):
        self.assertEqual(parse("一份鸡腿饭，12:25送到3号楼6积分，改为热干面，改到图书馆东门，改成5积分"),
                         dict(item="热干面 × 1", place="图书馆东门", deadline="12:25", points=5))
        self.assertEqual(parse("热干面不要加饭")["item"], "热干面 × 1")
        self.assertEqual(parse("热干面微辣改成不辣")["item"], "热干面 × 1（不辣）")
        self.assertEqual(parse("两份热干面改成一份")["item"], "热干面 × 1")
        self.assertEqual(parse("不要牛肉面，换成三鲜豆皮")["item"], "三鲜豆皮 × 1")
        self.assertIsNone(parse("给6积分改成4块钱")["points"])
        self.assertEqual(parse("十二点半前三栋，鸡排饭，积分：六"),
                         dict(item="鸡排饭 × 1", place="3号楼大堂", deadline="12:30", points=6))


if __name__ == "__main__":
    unittest.main()

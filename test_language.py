"""运行：python -B -m unittest test_language"""
import unittest

from language import MENU, PLACES, parse


class TaskCardLanguage(unittest.TestCase):
    def test_demo(self):
        self.assertEqual(parse("帮我带一份照烧鸡腿饭，12:25 前送到 3 号楼大堂，跑腿费 6 积分。"),
                         dict(item="照烧鸡腿饭 × 1", place="3号楼大堂", deadline="12:25", points=6))

    def test_spoken_and_reordered(self):
        self.assertEqual(parse("给六个积分，中午十二点二十五前到图书馆东门，带两碗牛肉面，微辣，不要香菜"),
                         dict(item="牛肉面 × 2（微辣、不要香菜）", place="图书馆东门", deadline="12:25", points=6))
        self.assertEqual(parse("五栋门口，愿付八积分，１２点半送达。番茄炒蛋饭一份"),
                         dict(item="番茄炒蛋饭 × 1", place="5号楼门口", deadline="12:30", points=8))
        self.assertEqual(parse("黄焖鸡，三号楼，下午一点一刻，跑腿费6"),
                         dict(item="黄焖鸡 × 1", place="3号楼大堂", deadline="13:15", points=6))

    def test_menu_and_locations(self):
        for dish in MENU:
            self.assertEqual(parse(dish)["item"], dish + " × 1")
        for where in PLACES:
            self.assertEqual(parse(where)["place"], where)

    def test_missing_and_conflicts(self):
        self.assertEqual(parse("谁能帮我带份饭"), dict(item="", place="", deadline="", points=None))
        self.assertEqual(parse("鸡腿饭或热干面，3号楼还是5号楼，12:25或12:30，6积分还是8积分？"),
                         dict(item="", place="", deadline="", points=None))
        self.assertEqual(parse("食堂11:50可取，12:25之前送到")["deadline"], "12:25")
        self.assertEqual(parse("13号楼，25:61送到")["place"], "")
        self.assertEqual(parse("13号楼，25:61送到")["deadline"], "")

    def test_points_are_not_cash_or_minutes(self):
        for fee in ["愿付6积分", "跑腿费6", "6分", "给6个积分", "给六分", "跑腿费：六",
                    "愿意给六个虚拟积分", "给6点积分"]:
            self.assertEqual(parse(fee)["points"], 6, fee)
        for text in ["12点25分", "中午十二点五分送到", "12:25分", "6分钟", "六分熟",
                     "跑腿费6元", "给6块钱", "人民币6元", "-6积分", "1.6积分", "100000积分"]:
            self.assertIsNone(parse(text)["points"], text)

    def test_no_raw_text_in_item(self):
        self.assertEqual(parse("牛肉面，联系人：虚拟代号X，电话：00000000000，房间999")["item"],
                         "牛肉面 × 1")
        self.assertEqual(parse("帮我带一份未登记的菜，联系虚拟代号X")["item"], "")


if __name__ == "__main__":
    unittest.main()

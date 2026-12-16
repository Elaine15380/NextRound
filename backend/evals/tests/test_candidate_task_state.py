import hashlib,importlib.util,unittest
from pathlib import Path
p=Path(__file__).resolve().parents[1]/'graders'/'candidate_task_state.py';s=importlib.util.spec_from_file_location('task_state',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class TaskStateTest(unittest.TestCase):
 def test_varied_followups_and_switches(self):
  cases={'介绍项目':'unknown','改成适合口述的版本':'expression','生成3—5分钟口述稿':'expression','再自然一点':'expression','展开项目第二部分':'expand','补充设计原因':'expand','接下来介绍项目乙':'project_switch','比较项目甲与项目乙':'cross_project'}
  for text,expected in cases.items():
   with self.subTest(text=text):self.assertEqual(m.route(text,topics=['项目甲','项目乙'],active_topic='项目甲'),expected)
 def test_changed_revoked_and_deleted_evidence_not_reused(self):
  sha=hashlib.sha256('原文'.encode()).hexdigest();saved=[{'id':'ok','sha256':sha},{'id':'changed','sha256':sha},{'id':'revoked','sha256':sha},{'id':'deleted','sha256':sha}]
  valid,rejected=m.validate_evidence(saved,currently_authorized=['ok','changed','deleted'],current_documents={'ok':'原文','changed':'新版','revoked':'原文'})
  self.assertEqual([x['id'] for x in valid],['ok']);self.assertEqual(len(rejected),3)
if __name__=='__main__':unittest.main()

INSERT INTO "Permission" ("id","key","resource","action","scope","label","module","updatedAt")
VALUES ('class-accounts-all','students.accounts.manage.all','students.accounts','manage','all','Kelola akun siswa dan wali di semua kelas','students',CURRENT_TIMESTAMP)
ON CONFLICT ("key") DO NOTHING;

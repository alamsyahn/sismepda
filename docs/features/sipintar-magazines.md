# E-Magazine SIPINTAR

Pengelolaan berada di https://sipintar.smpn2blitar.sch.id/admin/majalah. Admin sistem mendapat akses melalui bypass RBAC kanonik. Peran `pengurus_uks` mendapat `euks.magazines.manage` bersama `euks.content.read` melalui migrasi `20261203030000_pengurus_uks_magazines` dan template role. Izin lain dipertahankan; siswa/guru tidak diberi grant ini. Akun dengan role lain dapat diberi kedua izin melalui pengaturan akses Sismepda.

`GET /api/e-uks/portal/magazines` mengirim katalog publik. `?manage=1` mengirim draf dan batas unggah yang memerlukan izin. `POST` multipart untuk `action=save|delete` memakai cookie Auth.js, origin SIPINTAR/UKS lama yang persis cocok, dan otorisasi database terkini sebelum membaca body. Identitas client tidak menentukan izin. Prefilter proxy dilewati khusus module ini agar body PDF tidak terpotong oleh batas clone proxy 10 MB; setiap handler mengotorisasi sendiri.

Sumber bacaan: Heyzine HTTPS dengan ID 10 hex; Google Drive link file yang dinormalisasi ke `/preview` (resource key dipertahankan); atau PDF tersimpan. URL lain, folder, username/password dalam URL dan port nonstandar ditolak. Tidak ada pengambilan URL pengguna di server. Pengelola harus mengatur akses file Drive agar pembaca dapat membukanya.

Metadata: `id,title,category,sourceType,sourceUrl,published,version`, dengan `id` UUID untuk bacaan baru dan `legacy-<Heyzine ID>` untuk enam bacaan awal. `version=0` membuat bacaan, update harus cocok versi saat ini, konflik 409. ID dipertahankan ketika retry sehingga tidak membuat duplikasi. `pdf` dan `cover` opsional; PDF wajib untuk sumber PDF baru, dapat dipertahankan saat mengubah judul. Mengganti sumber ke link menghapus byte PDF lama. Hapus menyimpan tombstone dan mengosongkan byte, sehingga koleksi bawaan tidak muncul lagi.

PDF dan sampul berada pada tabel `EuksMagazine`, terpisah dari dokumen UKS privat. Keduanya tercakup backup PostgreSQL. Dua migrasi aditif membuat tabel dan permission; tidak ada seed katalog atau perubahan data kesehatan. Enam bacaan awal tetap tersedia dari katalog kode dan baru memiliki baris database saat diubah pengelola.

Slot unggah: `euks.magazine.pdf` (20 MB) dan `euks.magazine.cover` (2 MB). Kebijakan terpusat tetap otoritas batas. Multipart dibatasi dari Content-Length sebelum parsing dan dari jumlah byte stream, termasuk jika header tidak ada. Setiap berkas diperiksa ukuran/tipe lagi; PDF header + EOF, gambar JPEG/PNG/WebP magic bytes. SVG/HTML ditolak. Semua perubahan dan audit dibuat dalam transaksi yang sama.

`GET /api/e-uks/portal/magazines/:id/asset?kind=pdf|cover&v=...` mengirim byte terbit secara publik; draf membutuhkan kedua izin. Visibility dibaca ulang dalam query aset dengan versi yang sama untuk menghindari perubahan status di tengah request. MIME eksplisit, nosniff, inline PDF, cache private/no-store. Tidak masuk cache PWA. CSP frontend mengizinkan frame tiga sumber itu, sementara aset membatasi frame ancestors ke portal.

Validasi: unit URL/metadata/berkas/kebijakan; HTTP lokal memakai akun fiktif dengan role khusus dan cleanup untuk lifecycle PDF, draf, publikasi, source switch, versi bersamaan, hapus, pencabutan izin, akun nonaktif, magic bytes dan oversize. Browser frontend mencakup ketiga sumber, error penyimpanan yang mempertahankan input, draf, konfirmasi hapus, batas siswa dan viewport 320/390/1440.

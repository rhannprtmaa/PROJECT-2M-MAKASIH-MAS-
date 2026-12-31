import { buildWhatsAppLink } from '@/config/site'
import { Seo } from '@/components/seo/seo'
import { Container } from '@/components/layout/container'
import { SectionLabel } from '@/components/ui/section-label'

const sections = [
  {
    title: 'Tentang situs ini',
    body: [
      'Situs POS Basic adalah halaman profil brand dan blog yang memperkenalkan layanan POS untuk kantin kampus hingga kafe. Situs ini tidak menyediakan akun pengguna, formulir pendaftaran, maupun fitur transaksi.',
    ],
  },
  {
    title: 'Data yang kami terima',
    body: [
      'Kami tidak mengumpulkan data pribadi secara langsung melalui situs ini. Bila Anda menghubungi kami lewat WhatsApp, data yang Anda kirimkan (seperti nama, nomor telepon, dan isi pesan) akan kami terima dan gunakan hanya untuk menanggapi pertanyaan Anda.',
      'Situs ini juga dapat memakai analitik agregat dari Cloudflare Web Analytics untuk memahami jumlah kunjungan dan halaman yang paling sering dibaca. Analitik tersebut tidak dipakai untuk mengidentifikasi Anda secara pribadi.',
    ],
  },
  {
    title: 'Penggunaan informasi',
    body: [
      'Informasi yang Anda kirimkan melalui WhatsApp kami gunakan untuk menjawab pertanyaan, memberikan informasi paket, dan menindaklanjuti permintaan konsultasi. Kami tidak menjual data Anda kepada pihak ketiga.',
    ],
  },
  {
    title: 'Cookie dan analitik',
    body: [
      'Situs ini tidak memasang cookie iklan. Analitik Cloudflare yang dipakai bersifat agregat dan tidak memerlukan cookie pelacakan lintas situs. Anda dapat mengatur pemblokiran cookie atau skrip melalui pengaturan browser Anda.',
    ],
  },
  {
    title: 'Keamanan',
    body: [
      'Kami berupaya menjaga data yang Anda berikan dengan wajar dan hanya menyimpannya selama diperlukan untuk menindaklanjuti komunikasi Anda. Namun, tidak ada transmisi data melalui internet yang dapat dijamin sepenuhnya aman.',
    ],
  },
  {
    title: 'Hak Anda',
    body: [
      'Anda dapat meminta informasi, koreksi, atau penghapusan data yang pernah Anda kirimkan melalui WhatsApp kapan saja. Kami akan menanggapinya dalam waktu yang wajar.',
    ],
  },
  {
    title: 'Perubahan kebijakan',
    body: [
      'Kebijakan ini dapat diperbarui sewaktu-waktu seiring perkembangan layanan. Perubahan akan ditampilkan pada halaman ini beserta tanggal pembaruan terakhir.',
    ],
  },
]

export default function PrivacyPage() {
  return (
    <>
      <Seo
        title="Kebijakan Privasi"
        description="Kebijakan privasi situs profil brand dan blog POS Basic."
        path="/kebijakan-privasi"
      />

      <section className="bg-canvas pb-10 pt-12 lg:pb-12 lg:pt-16">
        <Container>
          <SectionLabel>Legal</SectionLabel>
          <h1 className="mt-4 max-w-2xl text-balance text-[38px] font-bold leading-[1.08] tracking-[-0.035em] text-ink sm:text-[48px]">
            Kebijakan Privasi
          </h1>
          <p className="mt-4 text-sm font-medium text-muted">
            Terakhir diperbarui: 31 Desember 2026
          </p>
        </Container>
      </section>

      <section className="bg-canvas pb-20 lg:pb-28">
        <Container>
          <div className="max-w-[760px] rounded-[24px] border border-line bg-white p-6 sm:p-10">
            <p className="text-[17px] leading-8 text-ink/90">
              Kami menghargai privasi Anda. Halaman ini menjelaskan informasi
              apa yang mungkin kami terima ketika Anda mengunjungi situs POS
              Basic dan bagaimana informasi tersebut digunakan.
            </p>

            {sections.map((section) => (
              <div key={section.title} className="mt-8">
                <h2 className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-ink">
                  {section.title}
                </h2>
                {section.body.map((paragraph) => (
                  <p
                    key={paragraph}
                    className="mt-3 text-[16px] leading-8 text-ink/85"
                  >
                    {paragraph}
                  </p>
                ))}
              </div>
            ))}

            <div className="mt-8">
              <h2 className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-ink">
                Hubungi kami
              </h2>
              <p className="mt-3 text-[16px] leading-8 text-ink/85">
                Pertanyaan tentang kebijakan ini dapat disampaikan melalui{' '}
                <a
                  href={buildWhatsAppLink(
                    'Halo POS Basic, saya ingin bertanya tentang kebijakan privasi situs.',
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-primary underline decoration-primary/40 underline-offset-4 transition-colors hover:text-primary-deep focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 rounded"
                >
                  WhatsApp POS Basic
                </a>
                .
              </p>
            </div>
          </div>
        </Container>
      </section>
    </>
  )
}

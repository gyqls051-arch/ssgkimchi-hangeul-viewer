import bannerUrl from '../assets/offcut-banner.png'

/**
 * 화면 맨 아래의 OFFCUT 광고. 그림이 앱에 들어 있어 인터넷 없이도 보인다.
 * 떠 있는 층이 아니라 세로 배치의 한 칸이라 문서나 단추를 가리지 않는다. 목적지는 메인에 고정돼 있다.
 */
export default function PromoBanner() {
  return (
    <aside className="promo" aria-label="광고">
      <span className="promo__tag">AD</span>
      <button
        type="button"
        className="promo__link"
        title="www.offcut.dev 를 기본 브라우저에서 엽니다"
        onClick={() => void window.api.openPromo()}
      >
        <img
          className="promo__image"
          src={bannerUrl}
          width={1680}
          height={200}
          draggable={false}
          alt="OFFCUT 광고 — 프리미어 플러그인: AI 자동 컷편집, AI 자동 자막 배치, 종합 AI 영상 소스, 로컬 아카이빙. 누르면 www.offcut.dev 가 열립니다."
        />
      </button>
    </aside>
  )
}

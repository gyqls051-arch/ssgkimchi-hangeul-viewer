import characterUrl from '../assets/character.svg'

/** 앱 캐릭터. 항상 장식이다. */
export default function Character({ className }: { className: string }) {
  return <img className={className} src={characterUrl} alt="" draggable={false} />
}

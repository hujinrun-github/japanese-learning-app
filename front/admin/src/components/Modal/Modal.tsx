import {useRef,useEffect} from 'react'
import type { ReactNode, MouseEvent } from 'react'
import styles from './Modal.module.css'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}

export default function Modal({ open, title, onClose, children }: ModalProps) {
  const card=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const modal=card.current
    if (!open||!modal)return
    modal.showModal()
    return ()=>modal.close()
  },[open])
  if (!open) return null

  function handleOverlayClick(e: MouseEvent) {
    if (e.target === e.currentTarget) onClose()
  }

  return (
    <dialog ref={card} aria-label={title} onCancel={onClose} className={styles.overlay} onClick={handleOverlayClick}>
      <div className={styles.card}>
        <div className={styles.header}>
          <h2 className={styles.title}>{title}</h2>
          <button aria-label="Close" className={styles.closeBtn} onClick={onClose}>
            &times;
          </button>
        </div>
        <div className={styles.body}>{children}</div>
      </div>
    </dialog>
  )
}

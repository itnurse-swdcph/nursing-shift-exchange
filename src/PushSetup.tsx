import { useEffect, useState } from 'react'
import { Bell, X } from 'lucide-react'
import { supabase } from './lib/supabase'

const VAPID_PUBLIC_KEY = 'BBogSNfGuuFUkgnRxNXA16N7tJ3rafK9A2HsTspmv7CAXoUcrFF1Asm2nJ3U4pXbzGdBXBYZhgxtw7_GhIzR2yM'
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
const register = () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)

function keyBytes(value: string) {
  const raw = atob((value + '='.repeat((4 - value.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, char => char.charCodeAt(0))
}

async function save(subscription: PushSubscription) {
  const { keys } = subscription.toJSON()
  const { error } = await supabase!.rpc('save_web_push_subscription', { p_endpoint: subscription.endpoint, p_p256dh: keys?.p256dh, p_auth: keys?.auth })
  if (error) throw error
}

// Called on logout so a shared computer stops receiving the previous user's notices.
export async function disablePush() {
  try {
    const registration = await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL)
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return
    await supabase?.rpc('delete_web_push_subscription', { p_endpoint: subscription.endpoint })
    await subscription.unsubscribe()
  } catch (error) { console.warn('push disable failed', error) }
}

export default function PushSetup({ blocked }: { blocked: boolean }) {
  const [open, setOpen] = useState(false)
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (!supported()) { setEnabled(false); return }
    void register().then(async registration => {
      const subscription = await registration.pushManager.getSubscription()
      if (subscription && Notification.permission === 'granted') { await save(subscription); setEnabled(true) }
      else setEnabled(false)
    }).catch(() => setEnabled(false))
  }, [])

  useEffect(() => {
    if (enabled !== false || blocked) return
    let until = 0
    try { until = Number(localStorage.getItem('push-later') || 0) } catch { /* storage unavailable */ }
    if (Date.now() > until) setOpen(true)
  }, [enabled, blocked])

  function close() {
    try { localStorage.setItem('push-later', String(Date.now() + 3 * 86400000)) } catch { /* storage unavailable */ }
    setOpen(false)
  }

  async function enable() {
    setBusy(true); setMessage('')
    try {
      if (!supported()) throw new Error('เบราว์เซอร์นี้ยังรับการแจ้งเตือนไม่ได้ กรุณาทำตามขั้นตอนติดตั้งด้านล่าง')
      if (await Notification.requestPermission() !== 'granted') throw new Error('ยังไม่ได้อนุญาตการแจ้งเตือน กรุณาเปิดสิทธิ์ในการตั้งค่าของเครื่อง')
      await register()
      const registration = await navigator.serviceWorker.ready
      await save(await registration.pushManager.getSubscription()
        ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
      setEnabled(true); setMessage('เปิดการแจ้งเตือนบนเครื่องนี้แล้ว')
    } catch (error) { setMessage((error as Error).message) }
    setBusy(false)
  }

  async function test() {
    setBusy(true)
    const { data, error } = await supabase!.functions.invoke('shift-exchange-line-notify', { body: { action: 'test_push' } })
    setMessage(!error && data?.sent ? 'ส่งข้อความทดสอบแล้ว' : 'ส่งข้อความทดสอบไม่สำเร็จ')
    setBusy(false)
  }

  return <>
    <button type="button" className="refresh-button" onClick={() => { setMessage(''); setOpen(true) }}><Bell size={15} /> แจ้งเตือนมือถือ</button>
    {open && <div className="modal-backdrop" onClick={close}>
      <section className="request-detail-modal push-modal" role="dialog" aria-modal="true" aria-label="ติดตั้งการแจ้งเตือนบนมือถือ" onClick={event => event.stopPropagation()}>
        <div className="modal-heading"><h3>รับการแจ้งเตือนบนมือถือ</h3><button className="modal-close" type="button" onClick={close} aria-label="ปิด"><X size={20} /></button></div>
        <figure className="push-qr"><img src={`${import.meta.env.BASE_URL}qr.png`} alt="QR code เข้าระบบแลกเปลี่ยนเวร" /><figcaption>ใช้คอมพิวเตอร์อยู่? สแกนด้วยกล้องมือถือเพื่อเปิดระบบ</figcaption></figure>
        <h4>iPhone / iPad (iOS 16.4 ขึ้นไป)</h4>
        <ol><li>เปิดเว็บด้วย Safari (ไม่ใช่ใน LINE)</li><li>กดปุ่มแชร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม”</li><li>เปิดระบบจากไอคอนบนหน้าจอโฮม แล้วเข้าสู่ระบบ</li><li>กด “แจ้งเตือนมือถือ” แล้วกด “เปิดการแจ้งเตือน” และ “อนุญาต”</li></ol>
        <h4>Android</h4>
        <ol><li>เปิดเว็บด้วย Chrome (ไม่ใช่ใน LINE) แล้วเข้าสู่ระบบ</li><li>กดเมนู ⋮ เลือก “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”</li><li>กด “เปิดการแจ้งเตือน” แล้วกด “อนุญาต”</li></ol>
        {message && <p role="status"><strong>{message}</strong></p>}
        <div className="push-actions">
          {enabled ? <button type="button" className="primary-button" disabled={busy} onClick={() => void test()}>ส่งข้อความทดสอบ</button>
            : <button type="button" className="primary-button" disabled={busy} onClick={() => void enable()}>เปิดการแจ้งเตือน</button>}
          <button type="button" className="secondary-button" onClick={close}>{enabled ? 'ปิด' : 'ไว้ทีหลัง'}</button>
        </div>
      </section>
    </div>}
  </>
}

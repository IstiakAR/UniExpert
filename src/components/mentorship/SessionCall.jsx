import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Mic, MicOff, Phone, PhoneOff, Video } from 'lucide-react'
import { api } from '../../lib/api'

function gatherIce(peer) {
  if (peer.iceGatheringState === 'complete') return Promise.resolve()
  return new Promise((resolve) => {
    const timer = window.setTimeout(done, 5000)
    function done() {
      window.clearTimeout(timer)
      peer.removeEventListener('icegatheringstatechange', check)
      resolve()
    }
    function check() {
      if (peer.iceGatheringState === 'complete' || peer.signalingState === 'closed') done()
    }
    peer.addEventListener('icegatheringstatechange', check)
    check()
  })
}

function MediaPreview({ stream, video, name, local = false }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream, video])

  return (
    <figure className="session-media-person">
      {video
        ? <video ref={ref} autoPlay playsInline muted={local} controls={!local} aria-label={`${name} video`} />
        : <audio ref={ref} autoPlay controls aria-label={`${name} audio`} />}
      <figcaption>{name}</figcaption>
    </figure>
  )
}

function CallPeer({ bookingId, access, call, peer, canReceiveVideo, initiator }) {
  const [negotiation, setNegotiation] = useState(null)
  const [connection, setConnection] = useState('connecting')
  const [remote, setRemote] = useState(null)
  const { connectionId, iceServers } = access
  const { mediaId, sdp, name } = peer

  const applySignal = useEffectEvent((current) => {
    if (!sdp || current.handled || !current.active) return
    current.handled = true
    current.receive(sdp).catch(() => {
      if (current.active) setConnection('failed')
    })
  })

  useEffect(() => {
    const rtc = new RTCPeerConnection({ iceServers })
    const incoming = new MediaStream()
    const current = {
      active: true,
      handled: false,
      async receive(description) {
        await rtc.setRemoteDescription({ type: initiator ? 'answer' : 'offer', sdp: description })
        if (!initiator && current.active) await sendDescription(await rtc.createAnswer())
      },
    }

    async function sendDescription(description) {
      await rtc.setLocalDescription(description)
      await gatherIce(rtc)
      if (!current.active) return
      await api.sendMentorshipSignal(bookingId, connectionId, {
        senderMediaId: call.mediaId, recipientMediaId: mediaId, sdp: rtc.localDescription.sdp,
      })
    }

    rtc.ontrack = ({ track }) => {
      incoming.addTrack(track)
      setRemote({ stream: incoming, video: incoming.getVideoTracks().length > 0 })
    }
    rtc.onconnectionstatechange = () => {
      if (current.active) setConnection(rtc.connectionState)
    }
    call.stream.getTracks().forEach((track) => rtc.addTrack(track, call.stream))
    if (initiator && canReceiveVideo && !call.video) rtc.addTransceiver('video', { direction: 'recvonly' })

    const timer = window.setTimeout(async () => {
      setNegotiation(current)
      if (initiator) {
        try {
          await sendDescription(await rtc.createOffer())
        } catch (err) {
          if (current.active && err.status !== 409) setConnection('failed')
        }
      }
    }, 0)

    return () => {
      current.active = false
      window.clearTimeout(timer)
      rtc.ontrack = null
      rtc.onconnectionstatechange = null
      rtc.close()
    }
  }, [bookingId, connectionId, iceServers, call, mediaId, canReceiveVideo, initiator])

  useEffect(() => {
    if (negotiation) applySignal(negotiation)
  }, [negotiation, sdp])

  if (connection === 'failed') return <p className="session-note">Call connection to {name} failed.</p>
  if (remote) return <MediaPreview {...remote} name={name} />
  return <p className="session-note">Connecting to {name}…</p>
}

export default function SessionCall({ booking, access, participants, userId, disabled }) {
  const [call, setCall] = useState(null)
  const [busy, setBusy] = useState(false)
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState('')
  const localStream = useRef(null)
  const mounted = useRef(false)
  const { id, modes } = booking
  const { connectionId } = access
  const videoAllowed = modes.includes('video')
  const audioAllowed = modes.includes('audio')
  const peers = participants.filter((person) => person.id !== userId && person.mediaId)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      localStream.current?.getTracks().forEach((track) => track.stop())
      localStream.current = null
    }
  }, [])

  async function start(video) {
    if (busy || call || disabled) return
    setBusy(true)
    setError('')
    let stream
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
        throw new Error('Your browser needs a secure connection to make calls.')
      }
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video })
      if (!mounted.current) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      localStream.current = stream
      const { mediaId } = await api.setMentorshipMedia(id, connectionId, true)
      if (mounted.current) setCall({ mediaId, stream, video })
    } catch (err) {
      stream?.getTracks().forEach((track) => track.stop())
      localStream.current = null
      if (mounted.current) {
        setError(['NotAllowedError', 'NotFoundError', 'NotReadableError'].includes(err.name)
          ? 'Allow access to an available microphone or camera, then try again.'
          : err.message)
      }
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  async function stop() {
    localStream.current?.getTracks().forEach((track) => track.stop())
    localStream.current = null
    setCall(null)
    setMuted(false)
    setBusy(true)
    setError('')
    try {
      await api.setMentorshipMedia(id, connectionId, false)
    } catch (err) {
      if (mounted.current) setError(err.message)
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  function toggleMicrophone() {
    call.stream.getAudioTracks().forEach((track) => { track.enabled = muted })
    setMuted(!muted)
  }

  return (
    <section className="room-calls" aria-label="Call controls">
      <div className="session-actions">
        {call ? (
          <>
            <button type="button" className="button button--ghost button--sm" onClick={toggleMicrophone} aria-pressed={muted}>
              {muted ? <MicOff size={15} /> : <Mic size={15} />} {muted ? 'Unmute' : 'Mute'}
            </button>
            <button type="button" className="button button--ghost button--sm is-danger" onClick={stop}>
              <PhoneOff size={15} /> End call
            </button>
          </>
        ) : (
          <>
            <button type="button" className="button button--ghost button--sm" onClick={() => start(false)}
              disabled={disabled || busy || !audioAllowed} title={audioAllowed ? undefined : 'Voice calls are unavailable for this booking'}>
              <Phone size={15} /> Voice call
            </button>
            <button type="button" className="button button--ghost button--sm" onClick={() => start(true)}
              disabled={disabled || busy || !videoAllowed} title={videoAllowed ? undefined : 'Video calls are unavailable for this booking'}>
              <Video size={15} /> Video call
            </button>
          </>
        )}
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {call && (
        <>
          {!peers.length && <p className="session-note" role="status">Waiting for someone to join the call.</p>}
          <div className="session-media">
            {call.video && <MediaPreview stream={call.stream} video name="You" local />}
            {peers.map((peer) => (
              <CallPeer key={peer.mediaId} bookingId={id} access={access} call={call} peer={peer}
                canReceiveVideo={videoAllowed} initiator={userId < peer.id} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}

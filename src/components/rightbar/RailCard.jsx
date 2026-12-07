// Card frame shared by every block in the right-hand rail.
export default function RailCard({ icon: Icon, title, action, children }) {
  return (
    <section className="rail-card">
      <div className="rail-card-head">
        <Icon size={16} />
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

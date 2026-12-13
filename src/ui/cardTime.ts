const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/** The person's own clock: "1:16 AM", or "01:16" where 24-hour time is usual. */
export const formatCardTime = (time: number) => timeFormat.format(new Date(time))

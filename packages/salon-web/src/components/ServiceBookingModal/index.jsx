import React from 'react'
import { useServiceBookingModal } from './hooks/useServiceBookingModal'
import ServiceBookingModalView from './ServiceBookingModalView'

const ServiceBookingModal = (props) => {
  const vm = useServiceBookingModal(props)
  return <ServiceBookingModalView {...props} vm={vm} />
}

export default ServiceBookingModal

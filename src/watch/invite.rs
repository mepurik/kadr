use std::net::Ipv4Addr;

const ALPHABET: &[u8] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const NONCE_BITS: u32 = 18;

pub fn encode(address: Ipv4Addr, entropy: u32) -> String {
    let mut value = (u64::from(u32::from(address)) << NONCE_BITS)
        | (u64::from(entropy) & ((1 << NONCE_BITS) - 1));
    let mut code = [0; 10];
    for digit in code.iter_mut().rev() {
        *digit = ALPHABET[(value & 31) as usize];
        value >>= 5;
    }
    String::from_utf8(code.to_vec()).expect("ASCII room code")
}

pub fn decode(invite: &str) -> Option<(String, Ipv4Addr)> {
    let code = invite.trim().to_ascii_uppercase();
    if code.len() != 10 {
        return None;
    }
    let mut value = 0u64;
    for digit in code.bytes() {
        value = (value << 5) | ALPHABET.iter().position(|&b| b == digit)? as u64;
    }
    let address = Ipv4Addr::from((value >> NONCE_BITS) as u32);
    usable(address).then_some((code, address))
}

pub fn usable(address: Ipv4Addr) -> bool {
    !address.is_unspecified() && !address.is_multicast() && !address.is_broadcast()
}

pub fn default_address() -> Option<Ipv4Addr> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    match socket.local_addr().ok()?.ip() {
        std::net::IpAddr::V4(address) => Some(address),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn invite_round_trip() {
        let address = Ipv4Addr::new(192, 168, 1, 21);
        let code = encode(address, 0x879ba);
        assert_eq!(10, code.len());
        assert_eq!(
            Some((code.clone(), address)),
            decode(&code.to_ascii_lowercase())
        );
        assert_ne!(code, encode(address, 123));
        assert!(decode("0000000000").is_none());
        assert!(decode("123456789?").is_none());
    }
}

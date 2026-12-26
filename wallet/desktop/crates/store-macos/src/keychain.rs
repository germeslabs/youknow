//! Credentials in Keychain Services.
//!
//! A release uses the data protection keychain, where an item belongs to an access group and macOS gives it only to
//! programs that are signed for this group. A program without the right signature gets an error. The older keychain in a
//! file asks the user instead, and a careless click would give the credentials away, so it exists only for tests.

// Keychain Services is a C interface. Each call says why it is sound.
#![allow(unsafe_code)]

use core_foundation::base::{CFType, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::data::CFData;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::{CFString, CFStringRef};
use security_framework_sys::access_control::kSecAttrAccessibleWhenUnlockedThisDeviceOnly;
use security_framework_sys::base::{
    errSecDuplicateItem as DUPLICATE_ITEM, errSecItemNotFound as ITEM_NOT_FOUND,
    errSecSuccess as SUCCESS,
};
use security_framework_sys::item::{
    kSecAttrAccessGroup, kSecAttrAccount, kSecAttrService, kSecAttrSynchronizable, kSecClass,
    kSecClassGenericPassword, kSecReturnData, kSecUseDataProtectionKeychain, kSecValueData,
};
use security_framework_sys::keychain_item::{
    SecItemAdd, SecItemCopyMatching, SecItemDelete, SecItemUpdate,
};
use thiserror::Error;
use youknow_wallet_import::Secret;
use youknow_wallet_import::store::{ItemName, SecretItems, StoreError};

const SERVICE: &str = "markets.youknow.wallet";

/// An item without a secret. A locked keychain can answer "no such item", and only an item that must exist tells the two
/// apart. The first use of the keychain creates it.
const READY_NAME: &str = "markets.youknow.wallet/ready";
const READY_VALUE: &[u8] = b"ready";

// Security/SecBase.h. The bindings do not have them.
const USER_CANCELED: i32 = -128;
const NO_ACCESS_FOR_ITEM: i32 = -25243;
const AUTH_FAILED: i32 = -25293;
const INTERACTION_NOT_ALLOWED: i32 = -25308;
const INTERACTION_REQUIRED: i32 = -25315;
const MISSING_ENTITLEMENT: i32 = -34018;

type Attributes = Vec<(CFString, CFType)>;

/// The access group of the signed app: the Apple team, a dot and a name. The app has to be signed with it in the
/// entitlement `keychain-access-groups`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AccessGroup(String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("an access group is a team of 10 letters or digits, a dot and a name")]
pub struct InvalidAccessGroup;

impl AccessGroup {
    pub fn new(team: &str, name: &str) -> Result<Self, InvalidAccessGroup> {
        let is_name = !name.is_empty()
            && name
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-'));
        if is_team(team) && is_name {
            Ok(Self(format!("{team}.{name}")))
        } else {
            Err(InvalidAccessGroup)
        }
    }
}

pub(crate) fn is_team(team: &str) -> bool {
    team.len() == 10
        && team
            .bytes()
            .all(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit())
}

/// The caller chooses the keychain. There is no search in another one.
enum Backend {
    DataProtection(AccessGroup),
    #[cfg(feature = "testing")]
    File(security_framework::os::macos::keychain::SecKeychain),
}

pub struct Keychain(Backend);

impl Keychain {
    /// The keychain for a release. Nothing is read yet.
    ///
    /// The items stay on this computer, are not in iCloud and can be read only while the user has it unlocked.
    pub fn data_protection(group: AccessGroup) -> Self {
        Self(Backend::DataProtection(group))
    }

    /// A keychain in a file. It never asks the user: the whole process loses the right to show a keychain prompt.
    #[cfg(feature = "testing")]
    pub fn file(path: &std::path::Path) -> Result<Self, StoreError> {
        use security_framework::os::macos::keychain::SecKeychain;

        // macOS opens a missing file without an error, and a write to it can report success.
        if !path.is_file() {
            return Err(StoreError::Unavailable);
        }
        let open = || {
            // The guard would allow the prompts again when dropped.
            std::mem::forget(SecKeychain::disable_user_interaction()?);
            SecKeychain::open(path)
        };
        open()
            .map(|keychain| Self(Backend::File(keychain)))
            .map_err(|error| refusal(error.code()))
    }

    /// A locked file answers "not authorized", the same as for a wrong program. The keychain of a release has a status
    /// of its own for it.
    fn refusal(&self, status: i32) -> StoreError {
        #[cfg(feature = "testing")]
        if let (AUTH_FAILED, Backend::File(keychain)) = (status, &self.0) {
            const UNLOCKED: u32 = 1;
            let mut state = 0;
            // SAFETY: the keychain is a valid object, and `state` is a place for one number.
            let asked = unsafe { SecKeychainGetStatus(keychain.as_concrete_TypeRef(), &mut state) };
            if asked == SUCCESS && state & UNLOCKED == 0 {
                return StoreError::Locked;
            }
        }
        refusal(status)
    }

    fn done(&self, status: i32) -> Result<(), StoreError> {
        if status == SUCCESS {
            Ok(())
        } else {
            Err(self.refusal(status))
        }
    }

    /// What identifies one item in the chosen keychain.
    fn query(&self, name: &str) -> Attributes {
        // SAFETY: reads constants of the linked framework.
        let mut query = unsafe {
            vec![
                (key(kSecClass), key(kSecClassGenericPassword).into_CFType()),
                (key(kSecAttrService), CFString::new(SERVICE).into_CFType()),
                (key(kSecAttrAccount), CFString::new(name).into_CFType()),
            ]
        };
        match &self.0 {
            // SAFETY: as above.
            Backend::DataProtection(group) => unsafe {
                query.push((
                    key(kSecUseDataProtectionKeychain),
                    CFBoolean::true_value().into_CFType(),
                ));
                query.push((
                    key(kSecAttrAccessGroup),
                    CFString::new(&group.0).into_CFType(),
                ));
                query.push((
                    key(kSecAttrSynchronizable),
                    CFBoolean::false_value().into_CFType(),
                ));
            },
            #[cfg(feature = "testing")]
            Backend::File(keychain) => {
                use core_foundation::array::CFArray;
                use security_framework_sys::item::kSecMatchSearchList;
                let only_this = CFArray::from_CFTypes(std::slice::from_ref(keychain));
                // SAFETY: as above.
                query.push((unsafe { key(kSecMatchSearchList) }, only_this.into_CFType()));
            }
        }
        query
    }

    /// The value, and when it may be read.
    fn content(&self, value: &[u8]) -> Attributes {
        // SAFETY: reads constants of the linked framework.
        let mut content =
            unsafe { vec![(key(kSecValueData), CFData::from_buffer(value).into_CFType())] };
        if matches!(self.0, Backend::DataProtection(_)) {
            // SAFETY: as above.
            content.push(unsafe {
                (
                    key(kSecAttrAccessible),
                    key(kSecAttrAccessibleWhenUnlockedThisDeviceOnly).into_CFType(),
                )
            });
        }
        content
    }

    fn add(&self, name: &str, value: &[u8]) -> i32 {
        let mut item = self.query(name);
        #[cfg(feature = "testing")]
        if let Backend::File(keychain) = &self.0 {
            use security_framework_sys::item::{kSecMatchSearchList, kSecUseKeychain};
            // SAFETY: reads constants of the linked framework.
            let (search, target) = unsafe { (key(kSecMatchSearchList), key(kSecUseKeychain)) };
            item.retain(|(name, _)| *name != search);
            item.push((target, keychain.as_CFType()));
        }
        item.extend(self.content(value));
        let item = CFDictionary::from_CFType_pairs(&item);
        // SAFETY: the dictionary outlives the call, and null means that no result is wanted.
        unsafe { SecItemAdd(item.as_concrete_TypeRef(), std::ptr::null_mut()) }
    }

    fn write(&self, name: &str, value: &[u8]) -> Result<(), StoreError> {
        match self.add(name, value) {
            DUPLICATE_ITEM => {
                let query = CFDictionary::from_CFType_pairs(&self.query(name));
                let content = CFDictionary::from_CFType_pairs(&self.content(value));
                // SAFETY: both dictionaries outlive the call.
                self.done(unsafe {
                    SecItemUpdate(query.as_concrete_TypeRef(), content.as_concrete_TypeRef())
                })
            }
            status => self.done(status),
        }
    }

    fn read(&self, name: &str) -> Result<Option<Secret>, StoreError> {
        let mut query = self.query(name);
        // SAFETY: reads a constant of the linked framework.
        query.push((
            unsafe { key(kSecReturnData) },
            CFBoolean::true_value().into_CFType(),
        ));
        let query = CFDictionary::from_CFType_pairs(&query);
        let mut found = std::ptr::null();
        // SAFETY: the dictionary outlives the call, and `found` is a place for one reference.
        match unsafe { SecItemCopyMatching(query.as_concrete_TypeRef(), &mut found) } {
            SUCCESS if !found.is_null() => {
                // SAFETY: a function with "Copy" in its name gives the reference to the caller.
                let found = unsafe { CFType::wrap_under_create_rule(found) };
                let data = found
                    .downcast_into::<CFData>()
                    .ok_or(StoreError::Unavailable)?;
                Ok(Some(Secret::new(data.bytes().to_vec())))
            }
            SUCCESS => Err(StoreError::Unavailable),
            ITEM_NOT_FOUND => Ok(None),
            status => Err(self.refusal(status)),
        }
    }
}

impl SecretItems for Keychain {
    /// The first call creates the item without a secret. The values of the vault are never changed.
    fn probe(&self) -> Result<(), StoreError> {
        if self.read(READY_NAME)?.is_none() {
            match self.add(READY_NAME, READY_VALUE) {
                // Another process was faster.
                DUPLICATE_ITEM => {}
                status => self.done(status)?,
            }
        }
        match self.read(READY_NAME)? {
            Some(value) if value.expose() == READY_VALUE => Ok(()),
            _ => Err(StoreError::Unavailable),
        }
    }

    fn put(&self, name: &ItemName, value: &Secret) -> Result<(), StoreError> {
        self.write(name.as_str(), value.expose())
    }

    fn get(&self, name: &ItemName) -> Result<Option<Secret>, StoreError> {
        if let Some(found) = self.read(name.as_str())? {
            return Ok(Some(found));
        }
        // The keychain may have been locked during that read only. "No such item" counts when it was usable before and
        // after the read.
        self.probe()?;
        let found = self.read(name.as_str())?;
        if found.is_none() {
            self.probe()?;
        }
        Ok(found)
    }

    fn delete(&self, name: &ItemName) -> Result<(), StoreError> {
        // macOS can delete an item that it would not show.
        self.probe()?;
        let query = CFDictionary::from_CFType_pairs(&self.query(name.as_str()));
        // SAFETY: the dictionary outlives the call.
        match unsafe { SecItemDelete(query.as_concrete_TypeRef()) } {
            ITEM_NOT_FOUND => Ok(()),
            status => self.done(status),
        }
    }
}

// The bindings do not have them.
#[link(name = "Security", kind = "framework")]
unsafe extern "C" {
    static kSecAttrAccessible: CFStringRef;
    #[cfg(feature = "testing")]
    fn SecKeychainGetStatus(
        keychain: security_framework_sys::base::SecKeychainRef,
        status: *mut u32,
    ) -> i32;
}

/// # Safety
/// `constant` is a string constant of a linked framework.
unsafe fn key(constant: CFStringRef) -> CFString {
    // SAFETY: a constant lives as long as the process, and the caller promises that it is one.
    unsafe { CFString::wrap_under_get_rule(constant) }
}

/// The number itself goes nowhere: the vault and the agent need only these three answers.
fn refusal(status: i32) -> StoreError {
    match status {
        INTERACTION_NOT_ALLOWED | INTERACTION_REQUIRED => StoreError::Locked,
        MISSING_ENTITLEMENT | AUTH_FAILED | NO_ACCESS_FOR_ITEM | USER_CANCELED => {
            StoreError::Denied
        }
        _ => StoreError::Unavailable,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_access_group_names_a_team() {
        assert!(AccessGroup::new("ABCDE12345", "markets.youknow.wallet").is_ok());
        for (team, name) in [
            ("", "wallet"),
            ("ABCDE1234", "wallet"),
            ("abcde12345", "wallet"),
            ("ABCDE1234*", "wallet"),
            ("ABCDE12345", ""),
            ("ABCDE12345", "*"),
        ] {
            assert_eq!(AccessGroup::new(team, name), Err(InvalidAccessGroup));
        }
    }

    #[test]
    fn only_a_locked_keychain_is_called_locked() {
        assert_eq!(refusal(INTERACTION_NOT_ALLOWED), StoreError::Locked);
        assert_eq!(refusal(MISSING_ENTITLEMENT), StoreError::Denied);
        assert_eq!(refusal(USER_CANCELED), StoreError::Denied);
        assert_eq!(refusal(-25291), StoreError::Unavailable);
    }
}

// Who can open a story, in the app's own names and order. "Open", never "see".
export const AUDIENCES = [
  { value: 'followers', label: 'Followers', note: 'Everyone whose follow request you accepted.' },
  { value: 'close_family', label: 'Close Family', note: 'Followers you have marked as close family.' },
  { value: 'custom_group', label: 'One of your groups', note: 'A named list you build from people you follow.' },
  { value: 'private', label: 'Private', note: 'Only you. You can still make a share link for it.' },
  { value: 'public', label: 'Public', note: 'Anyone, signed in or not. People who do not follow you see places only roughly.' },
]

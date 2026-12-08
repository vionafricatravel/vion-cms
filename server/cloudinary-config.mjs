
function unquote(value=''){
 const trimmed=value.trim();
 return trimmed.replace(/^(['"])([\s\S]*)\1$/,'$2').trim();
}

function setting(env,key){
 const value=unquote(env[key]);
 const assignment=key+'=';
 return unquote(value.startsWith(assignment)?value.slice(assignment.length):value);
}

export function cloudinaryConfig(env=process.env){
 const cloud_name=setting(env,'CLOUDINARY_CLOUD_NAME');
 const api_key=setting(env,'CLOUDINARY_API_KEY');
 const api_secret=setting(env,'CLOUDINARY_API_SECRET');
 if(!/^[a-z0-9][a-z0-9_-]*$/i.test(cloud_name)||!api_key||!api_secret
  ||/\s/.test(api_key)||/\s/.test(api_secret))return null;
 return {cloud_name,api_key,api_secret};
}

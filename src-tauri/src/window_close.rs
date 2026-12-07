use std::sync::atomic::{AtomicBool,Ordering};
static TITLEBAR: AtomicBool = AtomicBool::new(false);
pub fn titlebar_close()->bool { TITLEBAR.swap(false,Ordering::Relaxed) }
#[cfg(windows)]
mod native {
    use super::*;
    type Hwnd=*mut std::ffi::c_void;
    type Proc=unsafe extern "system" fn(Hwnd,u32,usize,isize,usize,usize)->isize;
    #[link(name="comctl32")]
    unsafe extern "system" {
        fn SetWindowSubclass(hwnd:Hwnd,proc:Option<Proc>,id:usize,data:usize)->i32;
        fn DefSubclassProc(hwnd:Hwnd,msg:u32,w:usize,l:isize)->isize;
    }
    unsafe extern "system" fn procedure(hwnd:Hwnd,msg:u32,w:usize,l:isize,_id:usize,_data:usize)->isize {
        if msg==0x0112 && w&0xfff0==0xf060 {
            // System close commands include the mouse position, if any.
            // Only a hit on the actual caption close button follows X settings.
            let caption=l!=0 && l!=1 && unsafe {DefSubclassProc(hwnd,0x0084,0,l)}==20;
            TITLEBAR.store(caption,Ordering::Relaxed);
        }
        unsafe { DefSubclassProc(hwnd,msg,w,l) }
    }
    pub fn install(window:&tauri::WebviewWindow)->tauri::Result<()> {
        let hwnd=window.hwnd()?.0;
        if unsafe {SetWindowSubclass(hwnd,Some(procedure),0x53544152,0)}==0 {
            return Err(std::io::Error::last_os_error().into());
        }
        Ok(())
    }
}
pub fn install(window:&tauri::WebviewWindow)->tauri::Result<()> {
    #[cfg(windows)] { return native::install(window); }
    #[cfg(not(windows))] { let _=window;Ok(()) }
}
